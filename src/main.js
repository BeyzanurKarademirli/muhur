import '@fontsource/bodoni-moda/500.css';
import '@fontsource/hanken-grotesk/400.css';
import '@fontsource/hanken-grotesk/600.css';
import './style.css';
import { UI } from './i18n.js';
import { InputError, readInput } from './core/decode.js';
import { loadContext } from './core/context.js';
import { assess } from './core/rules.js';
import { describeFinding, describeOperation } from './core/explain.js';
import { buildReport, fingerprint, reviewerAddress, sealReport } from './core/seal.js';
import { REGISTRY, askReviewer, isReviewer } from './core/registry.js';
import { checkProof, toProofFile } from './core/proof.js';
import { getSample } from './core/samples.js';
import { createScene } from './scene.js';

const $ = (id) => document.getElementById(id);
let lang = navigator.language?.startsWith('tr') ? 'tr' : 'en';
let current = null; // { tx, context, verdict }
let errorCode = null;
let sealed = null; // null | 'busy' | 'fail' | { hash, url }
let review = null; // null | 'busy' | 'bad' | 'fail' | 'none' | level sealed by the trusted reviewer
let proof = null; // null | 'busy' | result of checkProof
let run = 0; // ignores answers that arrive after a newer check started

let scene = { setLevel() {}, setProof() {} };
try {
  scene = createScene($('scene'), { result: $('result'), lesson: $('lesson'), verify: $('verify') });
} catch (error) {
  document.body.classList.add('flat');
  console.warn('3D scene is off:', error); // the checker works without it
}

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

function render() {
  const t = UI[lang];
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((n) => (n.textContent = t[n.dataset.t]));
  $('input').placeholder = t.placeholder;
  $('lang').textContent = lang === 'tr' ? 'English' : 'Türkçe';
  $('error').textContent = errorCode ? t[`e_${errorCode}`] : '';
  if (current) renderResult(t);
  renderProof(t);
}

function renderProof(t) {
  if (!proof) return;
  if (proof === 'busy') return $('verify-status').replaceChildren(t.verifying);
  const when = proof.status === 'match' ? ` ${new Date(proof.sealedAt).toLocaleString(lang)}` : '';
  const nodes = [
    el('strong', { className: proof.status, textContent: t[`p_${proof.status}`] }),
    el('p', { textContent: t[`p_${proof.status}_text`] + when }),
  ];
  if (proof.status === 'match') {
    const example = proof.report.accountData === 'example' ? ` (${t.d_example})` : '';
    nodes.push(el('p', { textContent: `${t.p_result}: ${t[`v_${proof.report.level}`] ?? '?'}${example}` }));
    nodes.push(el('p', { className: 'code', textContent: `${t.f_hash}: ${proof.report.transaction}` }));
    if (proof.reviewer) nodes.push(el('p', { className: 'code', textContent: `${t.p_reviewer}: ${proof.reviewer}` }));
  }
  if (proof.url) nodes.push(el('a', { href: proof.url, target: '_blank', rel: 'noopener', textContent: t.p_open }));
  $('verify-status').replaceChildren(...nodes);
}

const WORSE = ['clear', 'caution', 'danger'];
// A trusted reviewer can make the answer stricter, never softer.
const level = () => WORSE[Math.max(WORSE.indexOf(current.verdict.level), WORSE.indexOf(review))];

// A person may know something the rules cannot, such as a request that came from a
// stranger. They can seal a stricter verdict than the rules, not a softer one.
function renderOpinion(t) {
  $('opinion-row').hidden = Boolean(sealed?.url);
  const chosen = $('opinion').value;
  const allowed = WORSE.slice(WORSE.indexOf(current.verdict.level));
  $('opinion').replaceChildren(...allowed.map((value) => el('option', { value, textContent: t[`o_${value}`] })));
  $('opinion').value = allowed.includes(chosen) ? chosen : allowed[0];
}

function renderReview(t) {
  renderOpinion(t);
  $('ask').hidden = !REGISTRY || current.tx.onChain;
  const text = { busy: t.asking, bad: t.askBad, fail: t.askFail }[review] ?? (review ? t[`a_${review}`] : '');
  $('ask-status').textContent = text;
  $('ask-status').className = WORSE.includes(review) ? review : '';
  const mine = REGISTRY && sealed?.url ? reviewerAddress() : null;
  $('mine').hidden = !mine;
  $('mine-address').textContent = mine ?? '';
}

function renderResult(t) {
  renderReview(t);
  const { tx, context, verdict, report, print } = current;
  $('result').hidden = false;
  $('result').dataset.level = level();
  $('example').hidden = !context.example;
  $('verdict').textContent = tx.onChain ? t.state : t[`v_${level()}`];
  $('verdict-text').textContent = tx.onChain ? t.stateText : t[`v_${level()}_text`];
  $('steps').replaceChildren(...tx.operations.map((op) => el('li', { textContent: describeOperation(op, lang) })));
  $('findings-block').hidden = !verdict.findings.length;
  $('findings').replaceChildren(
    ...verdict.findings.map((f) => {
      const { title, detail } = describeFinding(f, lang);
      return el(
        'li',
        { className: f.severity },
        el('span', { className: 'tag', textContent: t.warn[f.severity] }),
        el('strong', { textContent: title }),
        el('p', { textContent: detail }),
      );
    }),
  );
  const facts = [
    [t.f_hash, tx.hash],
    [t.f_source, tx.source],
    [t.f_fee, `${Number(tx.maxFeeStroops) / 1e7} XLM`],
    [t.f_memo, tx.memo.text || t.none],
    [t.f_expires, tx.expiresAt ? new Date(tx.expiresAt * 1000).toLocaleString(lang) : t.none],
    [t.f_data, t[`d_${report.accountData}`]],
    [t.f_print, print],
    [t.f_seal, sealed?.hash ?? t.notSealed],
  ];
  $('print-date').textContent = `${t.f_checked}: ${new Date(context.now).toLocaleString(lang)}`;
  $('facts').replaceChildren(...facts.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })]));

  $('seal').disabled = sealed === 'busy';
  $('seal').hidden = Boolean(sealed?.url);
  $('proof').hidden = !sealed?.url;
  $('seal').textContent = sealed === 'busy' ? t.sealing : t.sealButton;
  $('seal-status').replaceChildren(
    ...(sealed?.url
      ? [el('a', { href: sealed.url, target: '_blank', rel: 'noopener', textContent: t.sealed })]
      : sealed === 'fail'
        ? [t.sealFail]
        : []),
  );
}

async function check(load) {
  const id = ++run;
  errorCode = null;
  $('check').disabled = true;
  render();
  $('check').textContent = UI[lang].checking;
  try {
    const { tx, context } = await load();
    const verdict = assess(tx, context);
    const report = buildReport(tx, verdict, context);
    const print = Array.from(await fingerprint(report), (b) => b.toString(16).padStart(2, '0')).join('');
    if (id !== run) return;
    sealed = null;
    review = null;
    $('opinion').value = verdict.level;
    current = { tx, context, verdict, report, print };
    scene.setLevel(current.verdict.level);
    render();
    $('result').focus({ preventScroll: true });
    $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  } catch (error) {
    if (id !== run) return;
    if (!(error instanceof InputError)) console.error(error);
    errorCode = error instanceof InputError ? error.code : 'badXdr';
  } finally {
    if (id === run) {
      $('check').disabled = false;
      render();
    }
  }
}

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  check(async () => {
    const tx = await readInput($('input').value, $('network').value);
    return { tx, context: await loadContext(tx) };
  });
});

document.querySelectorAll('[data-sample]').forEach((button) =>
  button.addEventListener('click', () =>
    check(async () => {
      const sample = getSample(button.dataset.sample);
      $('input').value = sample.xdr;
      $('network').value = sample.network;
      return { tx: await readInput(sample.xdr, sample.network), context: sample.context };
    }),
  ),
);

$('seal').addEventListener('click', async () => {
  const target = current;
  const report = { ...target.report, level: $('opinion').value };
  const print = Array.from(await fingerprint(report), (b) => b.toString(16).padStart(2, '0')).join('');
  sealed = 'busy';
  render();
  let outcome;
  try {
    outcome = await sealReport(report);
  } catch (error) {
    console.error(error);
    outcome = 'fail';
  }
  if (current !== target) return; // another transaction is on screen now
  sealed = outcome;
  if (outcome.url) Object.assign(target, { report, print }); // the proof file must hold what was sealed
  render();
});

$('proof').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([toProofFile(current.report, sealed.hash, sealed.contract)], { type: 'application/json' }));
  el('a', { href: url, download: `muhur-${current.tx.hash.slice(0, 8)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('ask').addEventListener('submit', async (event) => {
  event.preventDefault();
  const target = current;
  const who = $('trusted').value.trim();
  if (!isReviewer(who)) {
    review = 'bad';
    return render();
  }
  review = 'busy';
  render();
  let answer;
  try {
    answer = (await askReviewer(who, target.tx.hash)) ?? 'none';
  } catch (error) {
    console.error(error);
    answer = 'fail';
  }
  if (current !== target) return;
  review = answer;
  scene.setLevel(level());
  render();
});

$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(reviewerAddress());
  $('copy').textContent = UI[lang].copied;
});

// The browser's own "Save as PDF" keeps the text selectable and needs no library.
$('pdf').addEventListener('click', () => {
  const { title } = document;
  const details = document.querySelector('.result details');
  const wasOpen = details.open;
  details.open = true;
  document.title = `muhur-${current.tx.hash.slice(0, 8)}`; // suggested file name
  addEventListener('afterprint', () => {
    document.title = title;
    details.open = wasOpen;
  }, { once: true });
  window.print();
});

$('proof-file').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  event.target.value = ''; // so the same file can be chosen again
  proof = 'busy';
  render();
  proof = file.size > 100_000 ? { status: 'badFile' } : await checkProof(await file.text());
  scene.setProof(proof.status);
  render();
});

// Lesson texts fade as they leave their place, so they never run into the seal.
const steps = [...document.querySelectorAll('.scene-step > div')];
const still = matchMedia('(prefers-reduced-motion: reduce)');
const fadeSteps = () => {
  for (const step of steps) {
    const top = step.parentElement.getBoundingClientRect().top / innerHeight;
    step.style.opacity = still.matches ? 1 : Math.max(0, Math.min(1, top > 0 ? 1 - (top - 0.3) / 0.25 : 1 + (top + 0.03) / 0.08));
  }
};
addEventListener('scroll', fadeSteps, { passive: true });
addEventListener('resize', fadeSteps);
fadeSteps();

$('lang').addEventListener('click', () => {
  lang = lang === 'tr' ? 'en' : 'tr';
  render();
});

render();
