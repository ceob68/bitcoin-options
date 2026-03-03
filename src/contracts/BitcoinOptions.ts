import {
    Address,
    Blockchain,
    BytesWriter,
    Calldata,
    NetEvent,
    OP_NET,
    Revert,
} from '@btc-vision/btc-runtime/runtime';
import { StoredMapU256 } from '@btc-vision/btc-runtime/runtime/storage/maps/StoredMapU256';
import { u256 } from '@btc-vision/as-bignum/assembly';

const BLOCKS_PER_DAY:     u64 = 144;
const PROTOCOL_FEE_BPS:   u64 = 30;
const BPS_BASE:           u64 = 10000;
const CALL_TYPE:          u64 = 1;
const PUT_TYPE:           u64 = 2;

const pOptionCounter:     u16 = Blockchain.nextPointer;
const pOptionType:        u16 = Blockchain.nextPointer;
const pOptionWriter:      u16 = Blockchain.nextPointer;
const pOptionHolder:      u16 = Blockchain.nextPointer;
const pOptionStrike:      u16 = Blockchain.nextPointer;
const pOptionPremium:     u16 = Blockchain.nextPointer;
const pOptionCollateral:  u16 = Blockchain.nextPointer;
const pOptionExpiry:      u16 = Blockchain.nextPointer;
const pOptionActive:      u16 = Blockchain.nextPointer;
const pOptionExercised:   u16 = Blockchain.nextPointer;
const pOptionExpired:     u16 = Blockchain.nextPointer;
const pOptionSold:        u16 = Blockchain.nextPointer;

class OptionWrittenEvent extends NetEvent {
    constructor(optionId: u64, writer: Address, optionType: u64, strike: u64, premium: u64, expiry: u64) {
        const w = new BytesWriter(8 + 32 + 8 + 8 + 8 + 8);
        w.writeU64(optionId); w.writeAddress(writer); w.writeU64(optionType);
        w.writeU64(strike); w.writeU64(premium); w.writeU64(expiry);
        super('OptionWritten', w);
    }
}
class OptionBoughtEvent extends NetEvent {
    constructor(optionId: u64, buyer: Address, premium: u64) {
        const w = new BytesWriter(8 + 32 + 8);
        w.writeU64(optionId); w.writeAddress(buyer); w.writeU64(premium);
        super('OptionBought', w);
    }
}
class OptionExercisedEvent extends NetEvent {
    constructor(optionId: u64, holder: Address, profit: u64) {
        const w = new BytesWriter(8 + 32 + 8);
        w.writeU64(optionId); w.writeAddress(holder); w.writeU64(profit);
        super('OptionExercised', w);
    }
}
class OptionExpiredEvent extends NetEvent {
    constructor(optionId: u64, collateralReturned: u64) {
        const w = new BytesWriter(8 + 8);
        w.writeU64(optionId); w.writeU64(collateralReturned);
        super('OptionExpired', w);
    }
}

function optKey(optionId: u64): u256 { return u256.fromU64(optionId); }
function addrToU256(addr: Address): u256 { return u256.fromBytes(addr as Uint8Array); }
function u256ToAddr(val: u256): Address {
    const bytes = val.toBytes();
    const addr = new Uint8Array(32);
    for (let i = 0; i < 32; i++) addr[i] = bytes[i];
    return changetype<Address>(addr);
}

export class BitcoinOptions extends OP_NET {
    private readonly _optionCounter:    StoredMapU256;
    private readonly _optionType:       StoredMapU256;
    private readonly _optionWriter:     StoredMapU256;
    private readonly _optionHolder:     StoredMapU256;
    private readonly _optionStrike:     StoredMapU256;
    private readonly _optionPremium:    StoredMapU256;
    private readonly _optionCollateral: StoredMapU256;
    private readonly _optionExpiry:     StoredMapU256;
    private readonly _optionActive:     StoredMapU256;
    private readonly _optionExercised:  StoredMapU256;
    private readonly _optionExpired:    StoredMapU256;
    private readonly _optionSold:       StoredMapU256;

    public constructor() {
        super();
        this._optionCounter    = new StoredMapU256(pOptionCounter);
        this._optionType       = new StoredMapU256(pOptionType);
        this._optionWriter     = new StoredMapU256(pOptionWriter);
        this._optionHolder     = new StoredMapU256(pOptionHolder);
        this._optionStrike     = new StoredMapU256(pOptionStrike);
        this._optionPremium    = new StoredMapU256(pOptionPremium);
        this._optionCollateral = new StoredMapU256(pOptionCollateral);
        this._optionExpiry     = new StoredMapU256(pOptionExpiry);
        this._optionActive     = new StoredMapU256(pOptionActive);
        this._optionExercised  = new StoredMapU256(pOptionExercised);
        this._optionExpired    = new StoredMapU256(pOptionExpired);
        this._optionSold       = new StoredMapU256(pOptionSold);
    }

    public override onDeployment(_calldata: Calldata): void {
        this._optionCounter.set(u256.Zero, u256.One);
    }

    @emit('OptionWritten')
    public writeOption(calldata: Calldata): BytesWriter {
        const optionType   = calldata.readU64();
        const strike       = calldata.readU64();
        const premium      = calldata.readU64();
        const durationDays = calldata.readU64();
        const collateral   = calldata.readU64();
        const writer = Blockchain.tx.sender;
        const currentBlock = Blockchain.block.number;
        if (optionType != CALL_TYPE && optionType != PUT_TYPE) throw new Revert('Invalid option type');
        if (strike == 0) throw new Revert('Strike must be > 0');
        if (premium == 0) throw new Revert('Premium must be > 0');
        if (durationDays == 0 || durationDays > 365) throw new Revert('Duration 1-365 days');
        if (collateral == 0) throw new Revert('Collateral must be > 0');
        const expiryBlock = currentBlock + durationDays * BLOCKS_PER_DAY;
        const optionId = this._optionCounter.get(u256.Zero).toU64();
        const oKey = optKey(optionId);
        this._optionType.set(oKey, u256.fromU64(optionType));
        this._optionWriter.set(oKey, addrToU256(writer));
        this._optionHolder.set(oKey, u256.Zero);
        this._optionStrike.set(oKey, u256.fromU64(strike));
        this._optionPremium.set(oKey, u256.fromU64(premium));
        this._optionCollateral.set(oKey, u256.fromU64(collateral));
        this._optionExpiry.set(oKey, u256.fromU64(expiryBlock));
        this._optionActive.set(oKey, u256.One);
        this._optionExercised.set(oKey, u256.Zero);
        this._optionExpired.set(oKey, u256.Zero);
        this._optionSold.set(oKey, u256.Zero);
        this._optionCounter.set(u256.Zero, u256.fromU64(optionId + 1));
        this.emitEvent(new OptionWrittenEvent(optionId, writer, optionType, strike, premium, expiryBlock));
        const w = new BytesWriter(8);
        w.writeU64(optionId);
        return w;
    }

    @emit('OptionBought')
    public buyOption(calldata: Calldata): BytesWriter {
        const optionId = calldata.readU64();
        const buyer = Blockchain.tx.sender;
        const currentBlock = Blockchain.block.number;
        const oKey = optKey(optionId);
        if (this._optionActive.get(oKey) != u256.One) throw new Revert('Option not active');
        if (this._optionSold.get(oKey) == u256.One) throw new Revert('Option already sold');
        if (this._optionExpiry.get(oKey).toU64() <= currentBlock) throw new Revert('Option expired');
        const writer = u256ToAddr(this._optionWriter.get(oKey));
        if (addrToU256(buyer) == addrToU256(writer)) throw new Revert('Writer cannot buy own option');
        const premium = this._optionPremium.get(oKey).toU64();
        const fee = (premium * PROTOCOL_FEE_BPS) / BPS_BASE;
        const writerPremium = premium - fee;
        this._optionHolder.set(oKey, addrToU256(buyer));
        this._optionSold.set(oKey, u256.One);
        this.emitEvent(new OptionBoughtEvent(optionId, buyer, premium));
        const w = new BytesWriter(8 + 8);
        w.writeU64(optionId);
        w.writeU64(writerPremium);
        return w;
    }

    @emit('OptionExercised')
    public exerciseOption(calldata: Calldata): BytesWriter {
        const optionId = calldata.readU64();
        const holder = Blockchain.tx.sender;
        const currentBlock = Blockchain.block.number;
        const oKey = optKey(optionId);
        if (this._optionActive.get(oKey) != u256.One) throw new Revert('Option not active');
        if (this._optionSold.get(oKey) != u256.One) throw new Revert('Option not bought');
        if (this._optionExercised.get(oKey) == u256.One) throw new Revert('Already exercised');
        const storedHolder = u256ToAddr(this._optionHolder.get(oKey));
        if (addrToU256(holder) != addrToU256(storedHolder)) throw new Revert('Not option holder');
        const expiryBlock = this._optionExpiry.get(oKey).toU64();
        if (currentBlock > expiryBlock) throw new Revert('Option expired');
        const optionType = this._optionType.get(oKey).toU64();
        const strike     = this._optionStrike.get(oKey).toU64();
        const collateral = this._optionCollateral.get(oKey).toU64();
        let profit: u64;
        if (optionType == CALL_TYPE) {
            if (collateral <= strike) throw new Revert('Out of the money');
            profit = collateral - strike;
        } else {
            profit = strike < collateral ? strike : collateral;
        }
        const fee = (profit * PROTOCOL_FEE_BPS) / BPS_BASE;
        const holderProfit = profit - fee;
        this._optionExercised.set(oKey, u256.One);
        this._optionActive.set(oKey, u256.Zero);
        this.emitEvent(new OptionExercisedEvent(optionId, holder, holderProfit));
        const w = new BytesWriter(8);
        w.writeU64(holderProfit);
        return w;
    }

    @emit('OptionExpired')
    public expireOption(calldata: Calldata): BytesWriter {
        const optionId = calldata.readU64();
        const currentBlock = Blockchain.block.number;
        const oKey = optKey(optionId);
        if (this._optionActive.get(oKey) != u256.One) throw new Revert('Option not active');
        if (this._optionExercised.get(oKey) == u256.One) throw new Revert('Already exercised');
        const expiryBlock = this._optionExpiry.get(oKey).toU64();
        if (currentBlock <= expiryBlock) throw new Revert('Not yet expired');
        const collateral = this._optionCollateral.get(oKey).toU64();
        this._optionExpired.set(oKey, u256.One);
        this._optionActive.set(oKey, u256.Zero);
        this.emitEvent(new OptionExpiredEvent(optionId, collateral));
        const w = new BytesWriter(8);
        w.writeU64(collateral);
        return w;
    }

    public getOptionInfo(calldata: Calldata): BytesWriter {
        const optionId = calldata.readU64();
        const oKey = optKey(optionId);
        const optionType  = this._optionType.get(oKey).toU64();
        const strike      = this._optionStrike.get(oKey).toU64();
        const premium     = this._optionPremium.get(oKey).toU64();
        const collateral  = this._optionCollateral.get(oKey).toU64();
        const expiryBlock = this._optionExpiry.get(oKey).toU64();
        const isActive    = this._optionActive.get(oKey) == u256.One;
        const isSold      = this._optionSold.get(oKey) == u256.One;
        const isExercised = this._optionExercised.get(oKey) == u256.One;
        const isExpired   = this._optionExpired.get(oKey) == u256.One;
        const w = new BytesWriter(8 + 8 + 8 + 8 + 8 + 8 + 4);
        w.writeU64(optionId); w.writeU64(optionType); w.writeU64(strike);
        w.writeU64(premium); w.writeU64(collateral); w.writeU64(expiryBlock);
        w.writeBoolean(isActive); w.writeBoolean(isSold);
        w.writeBoolean(isExercised); w.writeBoolean(isExpired);
        return w;
    }
}
