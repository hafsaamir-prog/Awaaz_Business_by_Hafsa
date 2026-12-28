// Short labels in each owner's own language. The owner never has to read English.
// NOTE FOR THE REPORT: these strings are a first draft; have a native speaker of each language review them
// before the demo (Punjabi, Pashto, Sindhi and Saraiki especially).
export const LANGS = [
  { code: 'ur', native: 'اردو', speech: 'ur-PK', dir: 'rtl' },
  { code: 'pa', native: 'پنجابی', speech: 'pa-PK', dir: 'rtl' },
  { code: 'ps', native: 'پښتو', speech: 'ps-AF', dir: 'rtl' },
  { code: 'sd', native: 'سنڌي', speech: 'sd-PK', dir: 'rtl' },
  { code: 'skr', native: 'سرائیکی', speech: 'ur-PK', dir: 'rtl' },
];

const ur = {
  tapToSpeak: 'بولنے کے لیے دبائیں', tapToStop: 'ختم کرنے کے لیے دبائیں', listening: 'سن رہا ہوں…', understanding: 'سمجھ رہا ہوں…',
  confirm: 'ٹھیک ہے', cancel: 'منسوخ', done: 'ہو گیا', failed: 'نہیں ہو سکا', unsupported: 'یہ ابھی مجھ سے نہیں ہوتا', expired: 'وقت ختم، دوبارہ بولیں',
  repeat: 'صاف سنائی نہیں دیا، دوبارہ بولیں', todaySales: 'آج کی فروخت', pendingDues: 'باقی رقم', history: 'پچھلے کام',
  chooseCustomer: 'کون سا گاہک؟', addCustomerQ: 'نیا گاہک بنائیں؟', yes: 'ہاں', no: 'نہیں', sayMissing: 'یہ بتائیں:',
  login: 'داخل ہوں', phone: 'فون نمبر', sendCode: 'کوڈ بھیجیں', code: 'کوڈ', logout: 'باہر', chooseLanguage: 'اپنی زبان چنیں', changeLanguage: 'زبان بدلیں',
  sayBusinessName: 'اپنے کاروبار کا نام بولیں', iAmCustomer: 'میں گاہک ہوں', iAmOwner: 'میں دکاندار ہوں', saved: 'محفوظ',
  invoices: 'بل', payments: 'ادائیگیاں', reminders: 'یاد دہانی', notifications: 'اطلاعات', noData: 'کچھ نہیں',
  unpaid: 'ادا نہیں', partly_paid: 'کچھ ادا', paid: 'ادا ہو گیا', youSaid: 'آپ نے کہا', total: 'کل', due: 'باقی', newCustomer: 'نیا گاہک',
  create_invoice: 'بل', record_payment: 'ادائیگی', add_stock: 'مال', set_price: 'قیمت', add_customer: 'گاہک', send_reminder: 'یاد دہانی',
  apply_discount: 'رعایت', query_sales: 'فروخت', query_dues: 'باقی رقم', query_best_customer: 'بہترین گاہک', query_stock: 'مال کتنا ہے',
  today: 'آج', week: 'ہفتہ', month: 'مہینہ', amount: 'رقم', customerName: 'گاہک کا نام', unitPrice: 'قیمت', quantity: 'تعداد', phoneField: 'فون نمبر',
  productName: 'مال کا نام', name: 'نام', 'items.0.unitPrice': 'رقم', 'items.0.name': 'چیز کا نام', serverDown: 'آواز کی سہولت ابھی بند ہے', notified: 'گاہک کو اطلاع دے دی',
  newNotification: 'نئی اطلاع', voiceError: 'مائیکروفون نہیں چلا',
};

const pa = { ...ur, tapToSpeak: 'بولن لئی دباؤ', tapToStop: 'مکان لئی دباؤ', listening: 'سن رہیا آں…', understanding: 'سمجھ رہیا آں…',
  confirm: 'ٹھیک اے', cancel: 'رد کرو', done: 'ہو گیا', failed: 'نئیں ہو سکیا', unsupported: 'ایہہ ہݨے میتھوں نئیں ہندا', expired: 'ویلا مک گیا، فیر بولو',
  repeat: 'صاف نئیں سنیا، فیر بولو', todaySales: 'اج دی ورتوں', pendingDues: 'باقی رقم', history: 'پچھلے کم', chooseCustomer: 'کیہڑا گاہک؟',
  addCustomerQ: 'نواں گاہک بݨاؤ؟', yes: 'ہاں', no: 'نئیں', sayMissing: 'ایہہ دسو:', login: 'اندر آؤ', sendCode: 'کوڈ گھلو', logout: 'باہر',
  chooseLanguage: 'آپݨی بولی چݨو', changeLanguage: 'بولی بدلو', sayBusinessName: 'آپݨے کاروبار دا ناں بولو', iAmCustomer: 'میں گاہک آں', iAmOwner: 'میں دکاندار آں',
  invoices: 'بل', payments: 'ادائیگیاں', noData: 'کجھ نئیں', unpaid: 'ادا نئیں', partly_paid: 'کجھ ادا', paid: 'ادا ہو گیا', youSaid: 'تُسیں آکھیا', total: 'کل',
  due: 'باقی', newCustomer: 'نواں گاہک', today: 'اج', amount: 'رقم', customerName: 'گاہک دا ناں', unitPrice: 'قیمت', notified: 'گاہک نوں دس دتا' };

const ps = { ...ur, tapToSpeak: 'د ويلو لپاره کېکاږئ', tapToStop: 'د بندولو لپاره کېکاږئ', listening: 'اوريږم…', understanding: 'پوهېږم…', confirm: 'سمه ده',
  cancel: 'ردول', done: 'وشو', failed: 'ونه شو', unsupported: 'دا لا نه شم کولی', expired: 'وخت پای ته ورسېد، بیا ووايئ', repeat: 'روښانه ونه اورېدل شو، بیا ووايئ',
  todaySales: 'د نن پلور', pendingDues: 'پاتې پیسې', history: 'تیر کارونه', chooseCustomer: 'کوم پېرودونکی؟', addCustomerQ: 'نوی پېرودونکی جوړ کړم؟', yes: 'هو', no: 'نه',
  sayMissing: 'دا ووايئ:', login: 'ننوتل', phone: 'د تلیفون شمېره', sendCode: 'کوډ ولېږئ', code: 'کوډ', logout: 'وتل', chooseLanguage: 'خپله ژبه وټاکئ', changeLanguage: 'ژبه بدله کړئ',
  sayBusinessName: 'د خپل کاروبار نوم ووايئ', iAmCustomer: 'زه پېرودونکی یم', iAmOwner: 'زه دوکاندار یم', invoices: 'بلونه', payments: 'تادیات', reminders: 'یادونې',
  notifications: 'خبرتیاوې', noData: 'هېڅ نشته', unpaid: 'نه دی ورکړل شوی', partly_paid: 'یوه برخه ورکړل شوې', paid: 'ورکړل شوی', youSaid: 'تاسو وویل', total: 'ټول',
  due: 'پاتې', newCustomer: 'نوی پېرودونکی', today: 'نن', amount: 'اندازه', customerName: 'د پېرودونکي نوم', unitPrice: 'بیه', notified: 'پېرودونکي ته خبر ورکړل شو' };

const sd = { ...ur, tapToSpeak: 'ڳالهائڻ لاءِ دٻايو', tapToStop: 'ختم ڪرڻ لاءِ دٻايو', listening: 'ٻڌي رهيو آهيان…', understanding: 'سمجهي رهيو آهيان…', confirm: 'ٺيڪ آهي',
  cancel: 'رد ڪريو', done: 'ٿي ويو', failed: 'نه ٿي سگهيو', unsupported: 'هي مون کان اڃا نه ٿو ٿئي', expired: 'وقت ختم، ٻيهر ڳالهايو', repeat: 'صاف نه ٻڌو، ٻيهر ڳالهايو',
  todaySales: 'اڄ جي وڪري', pendingDues: 'باقي رقم', history: 'اڳيان ڪم', chooseCustomer: 'ڪهڙو گراهڪ؟', addCustomerQ: 'نئون گراهڪ ٺاهيان؟', yes: 'ها', no: 'نه',
  sayMissing: 'هي ٻڌايو:', login: 'داخل ٿيو', phone: 'فون نمبر', sendCode: 'ڪوڊ موڪليو', code: 'ڪوڊ', logout: 'ٻاهر', chooseLanguage: 'پنهنجي ٻولي چونڊيو', changeLanguage: 'ٻولي مٽايو',
  sayBusinessName: 'پنهنجي ڌنڌي جو نالو ڳالهايو', iAmCustomer: 'آئون گراهڪ آهيان', iAmOwner: 'آئون دڪاندار آهيان', invoices: 'بل', payments: 'ادائگيون', reminders: 'ياد ڏياريون',
  notifications: 'اطلاع', noData: 'ڪجهه ناهي', unpaid: 'ادا ناهي', partly_paid: 'ڪجهه ادا', paid: 'ادا ٿي ويو', youSaid: 'توهان چيو', total: 'ڪل', due: 'باقي',
  newCustomer: 'نئون گراهڪ', today: 'اڄ', amount: 'رقم', customerName: 'گراهڪ جو نالو', unitPrice: 'قيمت', notified: 'گراهڪ کي ٻڌائي ڇڏيو' };

const skr = { ...ur, tapToSpeak: 'بولݨ کیتے دباؤ', tapToStop: 'مکاوݨ کیتے دباؤ', listening: 'سݨدا پیا آں…', understanding: 'سمجھدا پیا آں…', confirm: 'ٹھیک ہے',
  cancel: 'رد کرو', done: 'تھی ڳیا', failed: 'کائناں تھیا', unsupported: 'ایہہ ہݨ مݙے کولوں کائناں تھیندا', expired: 'ویلہ مک ڳیا، فیر بولو', repeat: 'صاف کائناں سݨیا، فیر بولو',
  todaySales: 'اج دی ورتوں', pendingDues: 'باقی رقم', history: 'پچھلے کم', chooseCustomer: 'کیہڑا گاہک؟', addCustomerQ: 'نواں گاہک بݨاواں؟', yes: 'ہاں', no: 'نہ',
  sayMissing: 'ایہہ دسو:', login: 'اندر آؤ', sendCode: 'کوڈ گھلو', logout: 'باہر', chooseLanguage: 'آپݨی زبان چݨو', changeLanguage: 'زبان بدلو', sayBusinessName: 'آپݨے کاروبار دا ناں بولو',
  iAmCustomer: 'میں گاہک ہاں', iAmOwner: 'میں دکاندار ہاں', noData: 'کجھ کائناں', youSaid: 'تُساں آکھیا', newCustomer: 'نواں گاہک', today: 'اج', customerName: 'گاہک دا ناں',
  unitPrice: 'قیمت', notified: 'گاہک کوں دس ݙتا' };

const DICT = { ur, pa, ps, sd, skr };
export const t = (lang, key) => (DICT[lang] || ur)[key] ?? ur[key] ?? key;
export const meta = (lang) => LANGS.find((l) => l.code === lang) || LANGS[0];

// Optional spoken feedback so the owner does not have to read: uses the browser's own voices if any exist.
export function speak(lang, text) {
  try {
    if (typeof window === 'undefined' || !window.speechSynthesis || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = meta(lang).speech;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* no voice installed: the icons and numbers still carry the message */ }
}
