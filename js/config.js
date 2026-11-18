/* ==========================================
   ⚙️ კონფიგურაცია — ყველა მყარად ჩაწერილი მნიშვნელობა ერთ ადგილას
   ========================================== */

// Firebase-ის ვებ-კონფიგურაცია საიდუმლო არ არის — ის ყოველთვის ბრაუზერში ჩანს.
// მონაცემების რეალური დაცვა უზრუნველყოფილია Firestore-ის წესებით (იხ. firestore.rules).
const firebaseConfig = {
    apiKey: "AIzaSyCxFp5npK0n2RzdzLRq960iofFzM_Hq_8o",
    authDomain: "stockpipeline-2c77b.firebaseapp.com",
    projectId: "stockpipeline-2c77b",
    storageBucket: "stockpipeline-2c77b.firebasestorage.app",
    messagingSenderId: "315106209502",
    appId: "1:315106209502:web:19faf93c79edcdb9ec1c4f",
    measurementId: "G-J3E1KREV0N"
};

// UI-ში ადმინის ფუნქციების ჩვენება. ⚠️ ეს მხოლოდ ინტერფეისს მართავს —
// იგივე სია უნდა იყოს firestore.rules-სა და storage.rules-ში, წინააღმდეგ შემთხვევაში დაცვა არ მუშაობს.
const ADMIN_EMAILS = ["levan.medoshvili@gmail.com", "tornike.a@tbilisimedic.ge", "beqa.b@tbilisimedic.ge"];
// სუპერ ადმინი: ლიდის დახურვის თარიღის ნახვა და შეცვლა (თვეში სწორად მოსახვედრად)
const SUPER_ADMIN_EMAILS = ["levan.medoshvili@gmail.com"];

const STORAGE_BASE_URL = "https://firebasestorage.googleapis.com/v0/b/stockpipeline-2c77b.firebasestorage.app/o/products%2F";
const storageUrl = fileName => `${STORAGE_BASE_URL}${encodeURIComponent(fileName)}?alt=media`;
// ხელშეკრულებების ბლანკი: ლოგო (საიტზე, img/ საქაღალდეში — Word-ი მას ბმულით ტვირთავს), რეკვიზიტების ხაზი და წყლის ნიშანი
const CONTRACT_LOGO_PATH = "img/medic-logo.png";
const CONTRACT_LETTERHEAD = 'შპს "თბილისი მედიკ" ს/კ 404865286 | მის: ლუბლიანას ქ. #28ა 0159 თბილისი, საქართველო; ტელ: +995 32 375177 ელ.ფოსტა: info@medic.ge, ვებ-გვერდი:';
const CONTRACT_WEBSITE = "www.medic.ge";
const CONTRACT_WATERMARK = "TBILISI MEDIC LTD";
const INVOICE_LOGO_PATH = "img/medic-logo-square.png";

const COMPANY = {
    name: "შპს „თბილისი მედიკ“",
    idCode: "404865286",
    address: "ქ. თბილისი, ლუბლიანას ქ. #28ა",
    phone: "2375177",
    email: "info@medic.ge",
    bank: "ს.ს. „თიბისი ბანკი“",
    iban: "GE68TB7031036020100007",
    bankCode: "TBCBGE22",
    director: "მაია ზანგურაშვილი"
};

const DEFAULT_USD_RATE = 2.75;

// Firestore-ის დოკუმენტის ლიმიტი 1MB-ია და ფაილები base64-ით ~33%-ით იზრდება,
// ამიტომ ერთი მიმაგრებული ფაილი ამაზე დიდი ვერ იქნება. (ლოკალური რეჟიმი და ტასკები)
const MAX_ATTACHMENT_BYTES = 600 * 1024;

// ლიდის ფაილები Firebase Storage-ში ინახება — იგივე ლიმიტი უნდა იყოს storage.rules-ში (validUpload).
const MAX_STORAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
