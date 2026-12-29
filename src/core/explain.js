// Plain-language text, English and Turkish. Rules decide, this file only words it.
export const short = (a) => (a && a.length > 14 ? `${a.slice(0, 5)}…${a.slice(-5)}` : (a ?? '?'));

const LOCALE = { en: 'en-US', tr: 'tr-TR' };
const amount = (value, lang) => Number(value).toLocaleString(LOCALE[lang], { maximumFractionDigits: 7 });
const code = (asset) => (asset?.isNative?.() ? 'XLM' : (asset?.code ?? 'LP'));

const SETTINGS = {
  en: {
    add: (k) => `Give ${k} the power to sign for this account.`,
    remove: (k) => `Take signing power away from ${k}.`,
    off: 'Turn off this account’s own main key.',
    master: 'Change the weight of the main key.',
    rules: 'Change how many signatures are needed.',
    other: 'Change the account’s settings.',
  },
  tr: {
    add: (k) => `${k} anahtarına bu hesap adına imza yetkisi ver.`,
    remove: (k) => `${k} anahtarının imza yetkisini al.`,
    off: 'Hesabın kendi ana anahtarını devre dışı bırak.',
    master: 'Ana anahtarın ağırlığını değiştir.',
    rules: 'Kaç imza gerektiğini değiştir.',
    other: 'Hesabın ayarlarını değiştir.',
  },
};

function settings(op, words) {
  const parts = [];
  if (op.signer) parts.push((Number(op.signer.weight) > 0 ? words.add : words.remove)(short(op.signer.ed25519PublicKey)));
  if (op.masterWeight === 0) parts.push(words.off);
  else if (op.masterWeight !== undefined) parts.push(words.master);
  if ([op.lowThreshold, op.medThreshold, op.highThreshold].some((t) => t !== undefined)) parts.push(words.rules);
  return parts.join(' ') || words.other;
}

const OPERATIONS = {
  payment: {
    en: (o, n) => `Send ${n(o.amount)} ${code(o.asset)} to ${short(o.destination)}.`,
    tr: (o, n) => `${short(o.destination)} hesabına ${n(o.amount)} ${code(o.asset)} gönder.`,
  },
  createAccount: {
    en: (o, n) => `Open the new account ${short(o.destination)} with ${n(o.startingBalance)} XLM.`,
    tr: (o, n) => `${n(o.startingBalance)} XLM ile yeni ${short(o.destination)} hesabını aç.`,
  },
  pathPaymentStrictSend: {
    en: (o, n) => `Spend ${n(o.sendAmount)} ${code(o.sendAsset)}; ${short(o.destination)} receives at least ${n(o.destMin)} ${code(o.destAsset)}.`,
    tr: (o, n) => `${n(o.sendAmount)} ${code(o.sendAsset)} harca; ${short(o.destination)} en az ${n(o.destMin)} ${code(o.destAsset)} alır.`,
  },
  pathPaymentStrictReceive: {
    en: (o, n) => `Spend up to ${n(o.sendMax)} ${code(o.sendAsset)} so ${short(o.destination)} receives ${n(o.destAmount)} ${code(o.destAsset)}.`,
    tr: (o, n) => `${short(o.destination)} ${n(o.destAmount)} ${code(o.destAsset)} alsın diye en fazla ${n(o.sendMax)} ${code(o.sendAsset)} harca.`,
  },
  accountMerge: {
    en: (o) => `Close this account and send everything left in it to ${short(o.destination)}.`,
    tr: (o) => `Bu hesabı kapat ve içinde kalan her şeyi ${short(o.destination)} hesabına gönder.`,
  },
  setOptions: {
    en: (o) => settings(o, SETTINGS.en),
    tr: (o) => settings(o, SETTINGS.tr),
  },
  changeTrust: {
    en: (o) => (Number(o.limit) > 0 ? `Allow this account to hold ${code(o.line)}.` : `Stop holding ${code(o.line)}.`),
    tr: (o) => (Number(o.limit) > 0 ? `Hesabın ${code(o.line)} tutmasına izin ver.` : `${code(o.line)} tutmayı bırak.`),
  },
  manageData: {
    en: (o) => `Write or delete a small note named “${o.name}” on the account.`,
    tr: (o) => `Hesaba “${o.name}” adlı küçük bir not yaz ya da sil.`,
  },
  createClaimableBalance: {
    en: (o, n) => `Set aside ${n(o.amount)} ${code(o.asset)} for someone to claim.`,
    tr: (o, n) => `Birinin alabilmesi için ${n(o.amount)} ${code(o.asset)} ayır.`,
  },
  claimClaimableBalance: {
    en: () => 'Claim funds that were set aside for this account.',
    tr: () => 'Bu hesap için ayrılmış varlığı al.',
  },
  invokeHostFunction: {
    en: (o) => (o.calls.length ? `Run a smart contract: ${o.calls.map((c) => `${c.fn}()${c.contract ? ` on ${short(c.contract)}` : ''}`).join(', ')}.` : 'Upload smart contract code.'),
    tr: (o) => (o.calls.length ? `Akıllı sözleşme çalıştır: ${o.calls.map((c) => `${c.contract ? `${short(c.contract)} üzerinde ` : ''}${c.fn}()`).join(', ')}.` : 'Akıllı sözleşme kodu yükle.'),
  },
};
OPERATIONS.manageSellOffer = OPERATIONS.manageBuyOffer = OPERATIONS.createPassiveSellOffer = {
  en: (o) => `Place, change or cancel an order: sell ${code(o.selling)} for ${code(o.buying)}.`,
  tr: (o) => `Emir ver, değiştir ya da iptal et: ${code(o.selling)} satıp ${code(o.buying)} al.`,
};

export function describeOperation(op, lang) {
  const text = OPERATIONS[op.type]?.[lang];
  if (text) return text(op, (v) => amount(v, lang));
  return lang === 'tr' ? `Teknik işlem: ${op.type}.` : `Technical operation: ${op.type}.`;
}

// Each entry: [what we saw, why it matters or what to do]
const FINDINGS = {
  merge: {
    en: (f) => ['This empties and closes the account', `All remaining XLM goes to ${short(f.account)}. It cannot be undone.`],
    tr: (f) => ['Bu, hesabı boşaltıp kapatır', `Kalan tüm XLM ${short(f.account)} hesabına gider. Geri alınamaz.`],
  },
  addSigner: {
    en: (f) => ['Someone else gets signing power', `${f.account ? short(f.account) : 'A new key'} will be able to sign for this account. Only accept this if you are setting up shared control yourself.`],
    tr: (f) => ['Başka biri imza yetkisi alıyor', `${f.account ? short(f.account) : 'Yeni bir anahtar'} bu hesap adına imza atabilecek. Ortak yönetimi siz kurmuyorsanız kabul etmeyin.`],
  },
  masterOff: {
    en: () => ['Your own key stops working', 'The account’s main key loses its signing power. Together with a new signer, this hands the account over.'],
    tr: () => ['Kendi anahtarınız geçersiz oluyor', 'Hesabın ana anahtarı imza yetkisini kaybeder. Yeni bir imzacıyla birlikte bu, hesabı devretmek demektir.'],
  },
  thresholds: {
    en: () => ['Signing rules change', 'A different number of signatures may be needed from now on. A wrong value can lock the account.'],
    tr: () => ['İmza kuralları değişiyor', 'Artık farklı sayıda imza gerekebilir. Yanlış bir değer hesabı kilitleyebilir.'],
  },
  removeSigner: {
    en: () => ['A signer is removed', 'Check that you do not need this key to recover the account.'],
    tr: () => ['Bir imzacı kaldırılıyor', 'Hesabı kurtarmak için bu anahtara ihtiyacınız olmadığından emin olun.'],
  },
  largeShare: {
    en: (f) => [`About ${f.percent}% of the account’s XLM leaves`, 'Check the amount and the receiving address once more.'],
    tr: (f) => [`Hesaptaki XLM'nin yaklaşık %${f.percent} kadarı çıkıyor`, 'Tutarı ve alıcı adresini bir kez daha kontrol edin.'],
  },
  memoMissing: {
    en: (f) => ['The receiver requires a memo', `${short(f.account)} asks for a memo and there is none. Exchanges use it to credit you, so the money may be lost.`],
    tr: (f) => ['Alıcı açıklama (memo) istiyor', `${short(f.account)} memo istiyor ama işlemde yok. Borsalar parayı size bununla yazar; para kaybolabilir.`],
  },
  approve: {
    en: (f) => ['A spending permission is given', `${short(f.account)} will be able to take tokens later without asking again. Check the amount and how long it lasts.`],
    tr: (f) => ['Harcama izni veriliyor', `${short(f.account)} daha sonra yeniden sormadan token çekebilecek. Tutarı ve süreyi kontrol edin.`],
  },
  destNew: {
    en: (f) => ['The receiving account is very new', `${short(f.account)} was opened ${f.days < 1 ? 'less than a day' : `${f.days} day${f.days === 1 ? '' : 's'}`} before this check. New is not proof of fraud, but confirm the address with the person.`],
    tr: (f) => ['Alıcı hesap çok yeni', `${short(f.account)} bu kontrolden ${f.days < 1 ? 'bir günden kısa süre' : `${f.days} gün`} önce açılmış. Bu tek başına dolandırıcılık kanıtı değil, ama adresi kişiyle doğrulayın.`],
  },
  destMissing: {
    en: (f) => ['The receiving account does not exist', `${short(f.account)} was not found on this network. The transaction would probably fail. Check the address and the network.`],
    tr: (f) => ['Alıcı hesap bulunamadı', `${short(f.account)} bu ağda yok. İşlem büyük olasılıkla başarısız olur. Adresi ve ağı kontrol edin.`],
  },
  newAsset: {
    en: (f) => [`A new asset is accepted: ${f.code}`, `Anyone can create an asset with a familiar name. Check the issuer: ${f.issuer ? short(f.issuer) : 'liquidity pool'}.`],
    tr: (f) => [`Yeni bir varlık kabul ediliyor: ${f.code}`, `Tanıdık bir adla herkes varlık çıkarabilir. Çıkaran hesabı kontrol edin: ${f.issuer ? short(f.issuer) : 'likidite havuzu'}.`],
  },
  otherSource: {
    en: (f) => ['It also acts for another account', `One step runs on behalf of ${short(f.account)}, not the main account.`],
    tr: (f) => ['Başka bir hesap adına da işlem yapıyor', `Adımlardan biri ana hesap değil, ${short(f.account)} adına çalışıyor.`],
  },
  contractUnknown: {
    en: () => ['A contract we cannot fully read', 'We show the function name, but not everything its code does. Only sign if you trust the app that made this.'],
    tr: () => ['Tam okuyamadığımız bir sözleşme', 'Fonksiyonun adını gösteriyoruz ama kodunun yaptığı her şeyi göremiyoruz. Yalnızca bunu oluşturan uygulamaya güveniyorsanız imzalayın.'],
  },
  clawback: {
    en: () => ['An issuer takes tokens back', 'Assets are pulled out of a holder’s account.'],
    tr: () => ['Varlığı çıkaran, tokenları geri alıyor', 'Varlıklar bir kullanıcının hesabından çekiliyor.'],
  },
  freeze: {
    en: () => ['Someone’s permission to hold an asset changes', 'This can freeze or unfreeze an asset in an account.'],
    tr: () => ['Birinin varlık tutma izni değişiyor', 'Bu, bir hesaptaki varlığı dondurabilir ya da açabilir.'],
  },
  highFee: {
    en: (f) => ['The maximum fee is unusually high', `Up to ${f.xlm} XLM may be charged. Ordinary fees are a tiny fraction of 1 XLM.`],
    tr: (f) => ['En yüksek ücret alışılmadık ölçüde fazla', `${f.xlm} XLM'ye kadar kesilebilir. Olağan ücretler 1 XLM'nin çok küçük bir parçasıdır.`],
  },
  manyOps: {
    en: (f) => [`${f.count} steps in one transaction`, 'Read them all. A harmful step can hide among harmless ones.'],
    tr: (f) => [`Tek işlemde ${f.count} adım var`, 'Hepsini okuyun. Zararlı bir adım zararsızların arasına saklanabilir.'],
  },
  noExpiry: {
    en: () => ['It has no expiry time', 'Once signed, it could be sent much later than you expect.'],
    tr: () => ['Son geçerlilik zamanı yok', 'İmzalandıktan sonra, beklediğinizden çok daha geç gönderilebilir.'],
  },
  noAccountData: {
    en: () => ['Some account checks could not run', 'We could not look up every account, so age, balance and memo warnings may be missing.'],
    tr: () => ['Bazı hesap kontrolleri yapılamadı', 'Her hesaba bakamadık; hesap yaşı, bakiye ve memo uyarıları eksik olabilir.'],
  },
};

export function describeFinding(finding, lang) {
  const [title, detail] = FINDINGS[finding.id][lang](finding);
  return { title, detail };
}
export const FINDING_IDS = Object.keys(FINDINGS);
