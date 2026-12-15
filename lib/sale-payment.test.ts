import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { attachReference } from "./reference";
import { saleCanRelay, transactionPaysSale } from "./sale-payment";
import { TOKENS } from "./tokens";

const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

function signed(payer: Keypair, instructions: TransactionInstruction[]): Uint8Array {
  const tx = new Transaction();
  tx.feePayer = payer.publicKey;
  tx.recentBlockhash = Keypair.generate().publicKey.toBase58();
  for (const instruction of instructions) tx.add(instruction);
  tx.sign(payer);
  return tx.serialize();
}

function saleFor(input: {
  token: "SOL" | "USDC";
  vendor: Keypair;
  reference: Keypair;
  tokenAmount: string;
}) {
  const token = TOKENS[input.token];
  return {
    vendorWallet: input.vendor.publicKey.toBase58(),
    mint: token.mint,
    token: token.symbol,
    tokenAmount: input.tokenAmount,
    reference: input.reference.publicKey.toBase58(),
  };
}

test("the relay accepts only the open sale's exact transfer", () => {
  const payer = Keypair.generate();
  const vendor = Keypair.generate();
  const reference = Keypair.generate();
  const sol = SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: vendor.publicKey, lamports: 1_000_000_000 });
  const raw = signed(payer, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    attachReference(sol, reference.publicKey),
  ]);
  const sale = saleFor({ token: "SOL", vendor, reference, tokenAmount: "1" });
  assert.equal(transactionPaysSale(raw, sale), true);

  const other = Keypair.generate();
  const wrongDest = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: other.publicKey,
    lamports: 1_000_000_000,
  });
  assert.equal(
    transactionPaysSale(signed(payer, [attachReference(wrongDest, reference.publicKey)]), sale),
    false,
  );

  const wrongAmount = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: vendor.publicKey,
    lamports: 2,
  });
  assert.equal(
    transactionPaysSale(signed(payer, [attachReference(wrongAmount, reference.publicKey)]), sale),
    false,
  );

  const memo = new TransactionInstruction({ keys: [], programId: MEMO, data: Buffer.from("note") });
  const withMemo = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: vendor.publicKey,
    lamports: 1_000_000_000,
  });
  assert.equal(
    transactionPaysSale(signed(payer, [attachReference(withMemo, reference.publicKey), memo]), sale),
    false,
  );
  const bare = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: vendor.publicKey,
    lamports: 1_000_000_000,
  });
  assert.equal(transactionPaysSale(signed(payer, [bare]), sale), false);
});

test("a token payment must reach the vendor account for that mint", () => {
  const payer = Keypair.generate();
  const vendor = Keypair.generate();
  const reference = Keypair.generate();
  const mint = new PublicKey(TOKENS.USDC.mint);
  const source = getAssociatedTokenAddressSync(mint, payer.publicKey, true);
  const destination = getAssociatedTokenAddressSync(mint, vendor.publicKey, true);
  const transfer = createTransferCheckedInstruction(source, mint, destination, payer.publicKey, 1_500_000n, 6);
  const create = createAssociatedTokenAccountInstruction(payer.publicKey, destination, vendor.publicKey, mint);
  const raw = signed(payer, [create, attachReference(transfer, reference.publicKey)]);
  const sale = saleFor({ token: "USDC", vendor, reference, tokenAmount: "1.5" });
  assert.equal(transactionPaysSale(raw, sale), true);

  const data = Buffer.alloc(10);
  data[0] = 3;
  data.writeBigUInt64LE(1_500_000n, 1);
  const token2022 = new TransactionInstruction({
    programId: TOKEN_2022,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      { pubkey: reference.publicKey, isSigner: false, isWritable: false },
    ],
    data,
  });
  assert.equal(transactionPaysSale(signed(payer, [token2022]), sale), true);

  const stranger = Keypair.generate();
  const wrongAta = getAssociatedTokenAddressSync(mint, stranger.publicKey, true);
  const diverted = createTransferCheckedInstruction(source, mint, wrongAta, payer.publicKey, 1_500_000n, 6);
  assert.equal(
    transactionPaysSale(signed(payer, [attachReference(diverted, reference.publicKey)]), sale),
    false,
  );
});

test("a closed or expired sale cannot be relayed", () => {
  const now = 1_700_000_000_000;
  assert.equal(saleCanRelay({ status: "open", expiresAt: now }, now), true);
  assert.equal(saleCanRelay({ status: "open", expiresAt: now - 1 }, now), false);
  assert.equal(saleCanRelay({ status: "paid", expiresAt: now + 60_000 }, now), false);
});
