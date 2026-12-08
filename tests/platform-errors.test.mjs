import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { clientRenderer } from './client-renderer.mjs';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const { platformErrorMessage } = clientRenderer().load('src/lib/platform/errors.ts');
const reason = 'Insufficient native balance including gas reserve';
const deployedError = { error: { code: 'HTTP_400', message: { message: reason, error: 'Bad Request', statusCode: 400 } }, statusCode: 400 };

test('the deployed nested rejection reaches the real HTTP client with a deposit instruction', async () => {
  globalThis.fetch = async () => Response.json(deployedError, { status: 400 });
  const { api, PlatformError } = clientRenderer().load('src/lib/platform/client.ts');
  await assert.rejects(api('wallet'), error => {
    assert.ok(error instanceof PlatformError);
    assert.equal(error.status, 400);
    assert.match(error.message, /Not enough reAED.*payment and the network fee.*Add reAED.*INFRA/);
    assert.match(error.message, /USDT cannot pay the network fee/);
    assert.doesNotMatch(error.message, /Refresh and try again|HTTP_400|Bad Request/);
    return true;
  });
});

test('flat BFF and Nest error shapes have the same safe, actionable meaning', () => {
  const expected = platformErrorMessage(deployedError, 400);
  assert.equal(platformErrorMessage({ error: { message: reason } }, 400), expected);
  assert.equal(platformErrorMessage({ message: reason }, 400), expected);
  assert.match(platformErrorMessage({ error: { message: { message: 'The primary sale is not open for purchases.' } } }, 400), /sale is closed/);
  assert.match(platformErrorMessage({ error: { message: 'INFRA fee quote unavailable or inconsistent; prepare again after verification' } }, 503), /network fee could not be verified/);
  assert.match(platformErrorMessage({ error: { message: 'Network fee quote increased; prepare and review a new intent' } }, 400), /fresh one before approving/);
});

test('validation arrays identify the field without echoing submitted data', () => {
  for (const body of [{ message: ['quantity must be a string'] }, { error: { message: { message: ['quantity must be a string'] } } }]) {
    assert.match(platformErrorMessage(body, 400), /whole number of shares/);
  }
  assert.equal(platformErrorMessage({ message: ['privateField contains a private submitted value'] }, 400), 'Some details are invalid. Check the form and try again.');
});

test('unknown diagnostics, HTML, malformed envelopes and server failures never leak to users', () => {
  const secretDiagnostic = 'Prisma failure /private/service/path auth_token=synthetic-private-value <script>alert(1)</script>';
  for (const status of [400, 403, 404, 409, 429, 500, 503]) {
    for (const body of [null, {}, { error: { message: secretDiagnostic } }, { error: { message: { message: secretDiagnostic } } }, { message: [secretDiagnostic] }]) {
      const message = platformErrorMessage(body, status);
      assert.ok(message.length > 10);
      assert.doesNotMatch(message, /Prisma|private|auth_token|script|synthetic/);
    }
  }
  assert.match(platformErrorMessage(deployedError, 401), /session expired.*reID/);
});

test('interrupted writes never assert failure or unchanged funds and never retry automatically',async()=>{
 for(const failure of ['network','unreadable','gateway']) {
  let writes=0;
  globalThis.fetch=async path=>{
   if(String(path).endsWith('/auth/session'))return Response.json({authenticated:true,kind:'investor',csrfToken:'synthetic'});
   writes++;
   if(failure==='network')throw new Error('Synthetic network interruption');
   if(failure==='gateway')return Response.json({error:{message:'The platform service is unavailable. Please retry shortly.'}},{status:503});
   return new Response('<html>synthetic gateway</html>',{status:200});
  };
  const {api}=clientRenderer().load('src/lib/platform/client.ts');
  await assert.rejects(api('transactions/synthetic/submit',{method:'POST'}),error=>{
   assert.match(error.message,/may have reached.*Activity.*do not repeat an uncertain approval/);
   assert.doesNotMatch(error.message,/unchanged|not been changed|gateway|<html>/);return true;
  });
  assert.equal(writes,1);
  await assert.rejects(api('support',{method:'POST',body:{subject:'Synthetic'}}),/may already be saved.*check before repeating/);
  assert.equal(writes,2);
 }
});

// Approved audit items Q3, Q14 and Q15: plain wording, real refusal reasons and transient reads.
test('Q14: reads that fail for no specific reason are marked transient; known reasons and writes are not', async () => {
  const { api, PlatformError } = clientRenderer().load('src/lib/platform/client.ts');
  const cases = [
    [async () => { throw new Error('offline'); }, true, /^We couldn’t reach reSystem\. Check your connection and try again\.$/],
    [async () => new Response('<html>gateway</html>', { status: 200 }), true, /^We couldn’t load this right now\. Refresh the page and try again\.$/],
    [async () => Response.json({ error: { message: 'Prisma internals' } }, { status: 502 }), true, /^reSystem is temporarily unavailable\. Please try again shortly\.$/],
    [async () => Response.json({ error: { reason: 'MC_PHASE_LEFT' } }, { status: 409 }), false, /not enough shares left/],
    [async () => Response.json({ error: { message: 'INFRA read unavailable' } }, { status: 503 }), false, /INFRA data is temporarily unavailable/],
    [async () => Response.json({}, { status: 401 }), false, /session expired/],
  ];
  for (const [fetcher, transient, message] of cases) {
    globalThis.fetch = fetcher;
    await assert.rejects(api('wallet'), error => { assert.ok(error instanceof PlatformError); assert.equal(error.transient, transient); assert.match(error.message, message); return true; });
  }
  globalThis.fetch = async path => String(path).endsWith('/auth/session') ? Response.json({ authenticated: true, kind: 'investor', csrfToken: 'synthetic' }) : Response.json({}, { status: 503 });
  await assert.rejects(api('support', { method: 'POST', body: {} }), error => { assert.equal(error.transient, false); assert.match(error.message, /may already be saved/); return true; });
});

test('Q3/Q15: purchase refusals show the real reason in the glossary words; 403 never sends investors to reconnect', () => {
  const { platformErrorMessage } = clientRenderer().load('src/lib/platform/errors.ts');
  const message = text => platformErrorMessage({ error: { message: { message: text } } }, 403);
  assert.equal(message('Complete identity verification (KYC) in reID before buying.'), 'Verify your identity in reID before buying. Open reID, finish verification, then try again.');
  assert.match(message('This sale tier is open to approved HNI investors only. Contact support to join the waitlist.'), /approved HNI investors only\. Contact Support/);
  assert.match(platformErrorMessage({ message: 'This project is coming soon.' }, 400), /coming soon\. Purchases open when it launches/);
  assert.equal(platformErrorMessage({ message: 'The minimum purchase for this project is 5 blocks.' }, 400), 'The minimum purchase for this project is 5 shares. Choose a larger quantity.');
  assert.equal(platformErrorMessage({ message: 'The minimum purchase for this project is 1 block.' }, 400), 'The minimum purchase for this project is 1 share. Choose a larger quantity.');
  assert.match(platformErrorMessage({ message: 'You cannot use your own referral code.' }, 400), /own referral code/);
  const forbidden = platformErrorMessage({}, 403);
  assert.doesNotMatch(forbidden, /reconnect|permission/i);
  assert.match(forbidden, /Contact Support/);
  assert.doesNotMatch(platformErrorMessage({}, 500), /platform/i);
  assert.match(platformErrorMessage({ message: 'That quantity is not available; it exceeds the unsold primary supply.' }, 400), /unsold shares/);
  for (const body of [{ message: ['quantity must be a string'] }, { message: ['asset must be one of'] }, { message: ['recipient must be an address'] }]) assert.doesNotMatch(platformErrorMessage(body, 400), /fraction|reAED|INFRA/);
  assert.doesNotMatch(platformErrorMessage({ message: 'Payment asset required' }, 400), /reAED/);
});

test('Q15: investor-facing API reasons use shares, early access and fee coin', async () => {
  const { publicApiError } = await import('../src/lib/public-api-errors.ts');
  const text = reason => publicApiError({ error: { reason } }).message;
  assert.match(text('MC_WHITELIST_ONLY'), /early-access/);
  assert.match(text('PHASE_PRIVATE'), /early-access/);
  assert.match(text('PHASE_CAPACITY'), /shares remaining/);
  assert.match(text('MC_NO_GAS'), /fee coin \(TRX \/ BNB \/ ETH\)/);
  for (const reason of ['MC_WHITELIST_ONLY', 'PHASE_PRIVATE', 'PHASE_CAPACITY', 'MC_NO_GAS', 'INSUFFICIENT_GAS', 'INDEXER_NOT_READY']) assert.doesNotMatch(text(reason), /whitelist|blocks|fraction|network coin|indexer|tBNB/i, reason);
});
