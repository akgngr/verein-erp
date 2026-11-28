import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { CamtReturnParseError, parseCamtReturns } from "../../src/modules/sepa/lib/camt-returns";

// Synthetic camt.054 with one single return and one batch entry holding two returns plus a normal debit.
const CAMT054 = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.054.001.08">
 <BkToCstmrDbtCdtNtfctn>
  <Ntfctn>
   <Ntry>
    <Amt Ccy="EUR">60.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
    <BookgDt><Dt>2026-12-03</Dt></BookgDt>
    <NtryDtls><TxDtls>
     <Refs><EndToEndId>LS-2026-0004-1</EndToEndId></Refs>
     <Amt Ccy="EUR">60.00</Amt>
     <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">3.50</TtlChrgsAndTaxAmt><Rcrd><Amt Ccy="EUR">3.50</Amt></Rcrd></Chrgs>
     <RltdPties><Dbtr><Nm>Max Muster</Nm></Dbtr><DbtrAcct><Id><IBAN>DE02120300000000202051</IBAN></Id></DbtrAcct></RltdPties>
     <RtrInf><Rsn><Cd>AM04</Cd></Rsn></RtrInf>
    </TxDtls></NtryDtls>
   </Ntry>
   <Ntry>
    <Amt Ccy="EUR">125.50</Amt><CdtDbtInd>DBIT</CdtDbtInd>
    <BookgDt><DtTm>2026-12-04T08:00:00</DtTm></BookgDt>
    <NtryDtls>
     <TxDtls>
      <Refs><EndToEndId>LS-2026-0004-2</EndToEndId></Refs>
      <AmtDtls><InstdAmt><Amt Ccy="EUR">100.00</Amt></InstdAmt></AmtDtls>
      <RtrInf><Rsn><Cd>MD06</Cd></Rsn></RtrInf>
     </TxDtls>
     <TxDtls>
      <Refs><EndToEndId>LS-2026-0004-3</EndToEndId></Refs>
      <AmtDtls><TxAmt><Amt Ccy="EUR">25.50</Amt></TxAmt></AmtDtls>
      <Chrgs><Rcrd><Amt Ccy="EUR">2.00</Amt></Rcrd></Chrgs>
      <RtrInf><Rsn><Cd>bad code!</Cd></Rsn></RtrInf>
     </TxDtls>
    </NtryDtls>
   </Ntry>
   <Ntry>
    <Amt Ccy="EUR">10.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
    <BookgDt><Dt>2026-12-04</Dt></BookgDt>
    <NtryDtls><TxDtls><Refs><EndToEndId>OTHER-1</EndToEndId></Refs></TxDtls></NtryDtls>
   </Ntry>
  </Ntfctn>
 </BkToCstmrDbtCdtNtfctn>
</Document>`;

describe("SEPA CAMT returns (#677)", () => {
  it("reads return entries with original EndToEndId, code, amount and fee", () => {
    const rows = parseCamtReturns(CAMT054);
    assert.deepEqual(rows, [
      { endToEndId: "LS-2026-0004-1", reasonCode: "AM04", amountCents: 6000, feeCents: 350, bookingDate: "2026-12-03" },
      { endToEndId: "LS-2026-0004-2", reasonCode: "MD06", amountCents: 10000, feeCents: null, bookingDate: "2026-12-04" },
      // Invalid reason codes are dropped; charges never count as the returned amount.
      { endToEndId: "LS-2026-0004-3", reasonCode: null, amountCents: 2550, feeCents: 200, bookingDate: "2026-12-04" },
    ]);
  });

  it("never returns names or IBANs and rejects non-camt input", () => {
    const text = JSON.stringify(parseCamtReturns(CAMT054));
    assert.doesNotMatch(text, /Muster|DE02/);
    assert.throws(() => parseCamtReturns("<html><body>no</body></html>"), CamtReturnParseError);
    assert.deepEqual(parseCamtReturns(CAMT054.replace(/<RtrInf>[\s\S]*?<\/RtrInf>/g, "")), []);
  });

  it("ignores non-EUR amounts and DTD entities (no entity expansion)", () => {
    const foreign = CAMT054.replace('<Amt Ccy="EUR">60.00</Amt>\n     <Chrgs>', '<Amt Ccy="USD">60.00</Amt>\n     <Chrgs>');
    const rows = parseCamtReturns(foreign);
    // A non-EUR detail amount is never replaced by the entry total.
    assert.equal(rows.some((row) => row.endToEndId === "LS-2026-0004-1"), false);
    const xxe = `<?xml version="1.0"?><!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]>` + CAMT054.replace("LS-2026-0004-2", "&x;");
    assert.ok(!JSON.stringify(parseCamtReturns(xxe)).includes("root:"));
  });

  it("the service matches by EndToEndId and amount and reuses markReturned", () => {
    const src = readFileSync("src/modules/sepa/services/camt-returns.ts", "utf8");
    assert.match(src, /item\.amountCents !== entry\.amountCents/);
    assert.match(src, /await markReturned\(item\.runId, item\.id/);
    assert.match(src, /item\.status !== "COLLECTED"/);
    const action = readFileSync("src/modules/sepa/actions/sepa-actions.ts", "utf8");
    assert.match(action, /importCamtReturnsAction[\s\S]*permission: \{ definition: sepaPermissions, action: "update" \}/);
  });

  it("#682 review: rejects non-EUR currencies in either quote style and sums several charge records", () => {
    const singleQuoted = CAMT054.replace('<Amt Ccy="EUR">60.00</Amt>\n     <Chrgs>', "<Amt Ccy='USD'>60.00</Amt>\n     <Chrgs>").replace(/<Amt Ccy="EUR">60\.00<\/Amt><CdtDbtInd>/, "<Amt Ccy='USD'>60.00</Amt><CdtDbtInd>");
    assert.equal(parseCamtReturns(singleQuoted).some((row) => row.endToEndId === "LS-2026-0004-1"), false, "USD return is not read as EUR");
    const multiple = CAMT054.replace('<Chrgs><Rcrd><Amt Ccy="EUR">2.00</Amt></Rcrd></Chrgs>', "<Chrgs><Rcrd><Amt Ccy='EUR'>2.00</Amt></Rcrd><Rcrd><Amt Ccy=\"EUR\">1.25</Amt></Rcrd></Chrgs>");
    assert.equal(parseCamtReturns(multiple).find((row) => row.endToEndId === "LS-2026-0004-3")?.feeCents, 325);
  });
});
