import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { decimalToRaw } from "./money";
import { tokenBySymbol } from "./tokens";

const COMPUTE_BUDGET = new PublicKey("ComputeBudget111111111111111111111111111111");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

export function saleCanRelay(sale: { status: string; expiresAt: number }, now: number): boolean {
  return sale.status === "open" && now <= sale.expiresAt;
}

export function transactionPaysSale(
  raw: Uint8Array,
  sale: { vendorWallet: string; mint: string; token: string; tokenAmount: string; reference: string },
): boolean {
  const token = tokenBySymbol(sale.token);
  const expected = token ? decimalToRaw(sale.tokenAmount, token.decimals) : null;
  if (!token || !expected) return false;
  let tx: Transaction;
  try {
    tx = Transaction.from(raw);
  } catch {
    return false;
  }
  let vendor: PublicKey;
  let reference: string;
  let mint: PublicKey;
  try {
    vendor = new PublicKey(sale.vendorWallet);
    reference = new PublicKey(sale.reference).toBase58();
    mint = new PublicKey(sale.mint);
  } catch {
    return false;
  }
  const destination = token.native ? vendor : getAssociatedTokenAddressSync(mint, vendor, true);
  let payments = 0;

  for (const instruction of tx.instructions) {
    const program = instruction.programId;
    if (program.equals(COMPUTE_BUDGET) || program.equals(ATA_PROGRAM)) continue;
    const hasReference = instruction.keys.some((key) => key.pubkey.toBase58() === reference);
    if (token.native && program.equals(SystemProgram.programId)) {
      if (instruction.data.length < 12 || instruction.data.readUInt32LE(0) !== 2 || !hasReference) return false;
      const lamports = instruction.data.readBigUInt64LE(4);
      if (!instruction.keys[1]?.pubkey.equals(vendor) || lamports !== expected) return false;
      payments += 1;
      continue;
    }
    if (!token.native && (program.equals(TOKEN_PROGRAM_ID) || program.equals(TOKEN_2022))) {
      const kind = instruction.data[0];
      if (instruction.data.length < 9 || (kind !== 3 && kind !== 12) || !hasReference) return false;
      const amount = instruction.data.readBigUInt64LE(1);
      const paidMint = kind === 12 ? instruction.keys[1]?.pubkey : mint;
      const paidDestination = kind === 12 ? instruction.keys[2]?.pubkey : instruction.keys[1]?.pubkey;
      if (!paidMint?.equals(mint) || !paidDestination?.equals(destination) || amount !== expected) return false;
      payments += 1;
      continue;
    }
    return false;
  }
  return payments === 1;
}
