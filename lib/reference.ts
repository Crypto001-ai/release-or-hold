import { PublicKey, type TransactionInstruction } from "@solana/web3.js";

/** Solana Pay: the reference is a read-only account on the transfer so wallets can find it later. */
export function attachReference(ix: TransactionInstruction, reference: PublicKey): TransactionInstruction {
  ix.keys.push({ pubkey: reference, isSigner: false, isWritable: false });
  return ix;
}
