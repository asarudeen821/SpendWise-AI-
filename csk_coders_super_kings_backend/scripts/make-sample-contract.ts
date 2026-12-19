/**
 * Writes src/assets/sample-contract.pdf, the contract "Try a sample contract" reads: Adobe Creative Cloud,
 * 3 Jan 2026 to 2 Jan 2027, 30 days' notice, ₹2,450 a seat, 140 seats, renews automatically.
 * The API builds the same file in memory (sampleContractPdf), so this copy is for people to open and share.
 * Run: npm run make:sample
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { sampleContractPdf } from '../src/services/contracts/extract.service';

const out = path.join(__dirname, '..', 'src', 'assets', 'sample-contract.pdf');
writeFileSync(out, sampleContractPdf());
console.log(`Wrote ${out}`);
process.exit(0);
