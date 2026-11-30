/* strings.js — the words the page says, in the three languages it says them in.
 *
 * The key IS the English sentence, so a missing translation falls back to
 * English rather than to a dotted key nobody can read, and index.html stays
 * legible: data-i18n="Compress" says what it is.
 *
 * Translated: the app's own chrome. Not translated: messages the engine returns
 * for a particular file (they name methods and offsets), and the reference table
 * of formats — a spec table is read with the format names in it.
 */
(function (root) {
  "use strict";

  var STRINGS = {
  "en": {
    "Compress": "Compress",
    "Unpack": "Unpack",
    "Verify": "Verify",
    "Drop files or a folder to compress": "Drop files or a folder to compress",
    "Drop archives to unpack": "Drop archives to unpack",
    "Drop a manifest and the files it describes": "Drop a manifest and the files it describes",
    "or browse to choose": "or browse to choose",
    "Format": "Format",
    "ZIP method": "ZIP method",
    "DEFLATE wrapper": "DEFLATE wrapper",
    "Deflate (compressed)": "Deflate (compressed)",
    "Store (no compression)": "Store (no compression)",
    "Your files": "Your files",
    "+ Add files": "+ Add files",
    "+ Add folder": "+ Add folder",
    "Filter": "Filter",
    "name or folder": "name or folder",
    "Sort": "Sort",
    "Name": "Name",
    "Largest first": "Largest first",
    "Smallest first": "Smallest first",
    "Password": "Password",
    "Total selected": "Total selected",
    "Unpacked size": "Unpacked size",
    "Files checked": "Files checked",
    "Compress & download": "Compress & download",
    "Download all as ZIP": "Download all as ZIP",
    "Download individually": "Download individually",
    "Download as ZIP": "Download as ZIP",
    "Choose files to verify": "Choose files to verify",
    "Output": "Output",
    "Saved": "Saved",
    "Share of the original": "Share of the original",
    "What was written": "What was written",
    "What came out": "What came out",
    "Private by construction": "Private by construction",
    "Files are read in this tab and never sent anywhere. The page has no analytics and no CDN to call.": "Files are read in this tab and never sent anywhere. The page has no analytics and no CDN to call.",
    "Checked, not assumed": "Checked, not assumed",
    "Every entry's CRC-32 is verified as it comes out, and you can take a SHA-256 manifest with the files.": "Every entry's CRC-32 is verified as it comes out, and you can take a SHA-256 manifest with the files.",
    "Folder shapes kept": "Folder shapes kept",
    "Unpacking keeps the folder structure, and a path that tries to climb out of it is refused.": "Unpacking keeps the folder structure, and a path that tries to climb out of it is refused."
  },
  "hi": {
    "Compress": "कंप्रेस",
    "Unpack": "अनपैक",
    "Verify": "वेरिफाई",
    "Drop files or a folder to compress": "कंप्रेस करने के लिए फ़ाइलें या फ़ोल्डर ड्रॉप करें",
    "Drop archives to unpack": "अनपैक करने के लिए आर्काइव ड्रॉप करें",
    "Drop a manifest and the files it describes": "एक मैनिफेस्ट और उससे जुड़ी फ़ाइलें ड्रॉप करें",
    "or browse to choose": "या चुनने के लिए ब्राउज़ करें",
    "Format": "फ़ॉर्मेट",
    "ZIP method": "ZIP विधि",
    "DEFLATE wrapper": "डीफ्लेट रैपर",
    "Deflate (compressed)": "डिफ्लेट (कंप्रेस्ड)",
    "Store (no compression)": "स्टोर (बिना कंप्रेसन)",
    "Your files": "आपकी फ़ाइलें",
    "+ Add files": "+ फ़ाइलें जोड़ें",
    "+ Add folder": "+ फ़ोल्डर जोड़ें",
    "Filter": "फ़िल्टर",
    "name or folder": "नाम या फ़ोल्डर",
    "Sort": "सॉर्ट",
    "Name": "नाम",
    "Largest first": "सबसे बड़ा पहले",
    "Smallest first": "सबसे छोटा पहले",
    "Password": "पासवर्ड",
    "Total selected": "कुल चयनित",
    "Unpacked size": "अनपैक्ड आकार",
    "Files checked": "जांची गई फ़ाइलें",
    "Compress & download": "कंप्रेस और डाउनलोड",
    "Download all as ZIP": "सभी को ZIP के रूप में डाउनलोड करें",
    "Download individually": "अलग-अलग डाउनलोड करें",
    "Download as ZIP": "ZIP के रूप में डाउनलोड करें",
    "Choose files to verify": "वेरिफाई करने के लिए फ़ाइलें चुनें",
    "Output": "आउटपुट",
    "Saved": "सेव किया गया",
    "Share of the original": "मूल का हिस्सा",
    "What was written": "क्या लिखा गया था",
    "What came out": "क्या निकला",
    "Private by construction": "बनावट से प्राइवेट",
    "Files are read in this tab and never sent anywhere. The page has no analytics and no CDN to call.": "फ़ाइलों को इस टैब में पढ़ा जाता है और कहीं नहीं भेजा जाता। पेज में कोई एनालिटिक्स और कॉल करने के लिए कोई CDN नहीं है।",
    "Checked, not assumed": "जांची गई, मानकर नहीं",
    "Every entry's CRC-32 is verified as it comes out, and you can take a SHA-256 manifest with the files.": "हर एंट्री का CRC-32 आउटपुट आते ही वेरिफाई किया जाता है, और आप फ़ाइलों के साथ एक SHA-256 मैनिफेस्ट ले सकते हैं।",
    "Folder shapes kept": "फ़ोल्डर का ढांचा बरकरार",
    "Unpacking keeps the folder structure, and a path that tries to climb out of it is refused.": "अनपैक करने से फ़ोल्डर का ढांचा बरकरार रहता है, और बाहर निकलने की कोशिश करने वाले किसी भी पाथ को मना कर दिया जाता है।"
  },
  "gu": {
    "Compress": "કમ્પ્રેસ",
    "Unpack": "અનપેક",
    "Verify": "ચકાસો",
    "Drop files or a folder to compress": "કમ્પ્રેસ કરવા માટે ફાઇલો અથવા ફોલ્ડર ડ્રોપ કરો",
    "Drop archives to unpack": "અનપેક કરવા માટે આર્કાઇવ્સ ડ્રોપ કરો",
    "Drop a manifest and the files it describes": "મેનિફેસ્ટ અને તે વર્ણવે છે તે ફાઇલો ડ્રોપ કરો",
    "or browse to choose": "અથવા પસંદ કરવા માટે બ્રાઉઝ કરો",
    "Format": "ફોર્મેટ",
    "ZIP method": "ZIP પદ્ધતિ",
    "DEFLATE wrapper": "ડીફ્લેટ રેપર",
    "Deflate (compressed)": "ડિફ્લેટ (કમ્પ્રેસ્ડ)",
    "Store (no compression)": "સ્ટોર (કોઈ કમ્પ્રેશન નહીં)",
    "Your files": "તમારી ફાઇલો",
    "+ Add files": "+ ફાઇલો ઉમેરો",
    "+ Add folder": "+ ફોલ્ડર ઉમેરો",
    "Filter": "ફિલ્ટર",
    "name or folder": "નામ અથવા ફોલ્ડર",
    "Sort": "સોર્ટ",
    "Name": "નામ",
    "Largest first": "સૌથી મોટું પહેલા",
    "Smallest first": "સૌથી નાનું પહેલા",
    "Password": "પાસવર્ડ",
    "Total selected": "કુલ પસંદ કરેલ",
    "Unpacked size": "અનપેક કરેલ કદ",
    "Files checked": "ચકાસેલી ફાઇલો",
    "Compress & download": "કમ્પ્રેસ કરો અને ડાઉનલોડ કરો",
    "Download all as ZIP": "બધી ZIP તરીકે ડાઉનલોડ કરો",
    "Download individually": "અલગથી ડાઉનલોડ કરો",
    "Download as ZIP": "ZIP તરીકે ડાઉનલોડ કરો",
    "Choose files to verify": "ચકાસવા માટે ફાઇલો પસંદ કરો",
    "Output": "આઉટપુટ",
    "Saved": "સેવ કરેલ",
    "Share of the original": "મૂળનું પ્રમાણ",
    "What was written": "શું લખવામાં આવ્યું હતું",
    "What came out": "શું બહાર આવ્યું",
    "Private by construction": "રચના દ્વારા ખાનગી",
    "Files are read in this tab and never sent anywhere. The page has no analytics and no CDN to call.": "ફાઇલો આ ટેબમાં વાંચવામાં આવે છે અને ક્યારેય બીજે મોકલવામાં આવતી નથી. પૃષ્ઠમાં કોઈ એનાલિટિક્સ નથી અને કૉલ કરવા માટે કોઈ CDN નથી.",
    "Checked, not assumed": "ચકાસેલ, ધારણા નહીં",
    "Every entry's CRC-32 is verified as it comes out, and you can take a SHA-256 manifest with the files.": "દરેક એન્ટ્રીનું CRC-32 તે બહાર આવે તેમ ચકાસવામાં આવે છે, અને તમે ફાઇલો સાથે SHA-256 મેનિફેસ્ટ લઈ શકો છો.",
    "Folder shapes kept": "ફોલ્ડર આકાર જાળવી રાખેલ છે",
    "Unpacking keeps the folder structure, and a path that tries to climb out of it is refused.": "અનપેકિંગ ફોલ્ડર માળખું જાળવી રાખે છે, અને તેમાંથી બહાર નીકળવાનો પ્રયાસ કરતો માર્ગ નકારવામાં આવે છે."
  }
};

  var LANGUAGES = { en: "English", hi: "\u0939\u093f\u0928\u094d\u0926\u0940", gu: "\u0a97\u0ac1\u0a9c\u0ab0\u0abe\u0aa4\u0ac0" };
  var current = "en";

  function t(text) {
    var table = STRINGS[current];
    return (table && table[text]) || text;
  }

  function apply(node) {
    var scope = node || document;
    scope.querySelectorAll("[data-i18n]").forEach(function (element) {
      element.textContent = t(element.getAttribute("data-i18n"));
    });
    scope.querySelectorAll("[data-i18n-placeholder]").forEach(function (element) {
      element.setAttribute("placeholder", t(element.getAttribute("data-i18n-placeholder")));
    });
    scope.querySelectorAll("[data-i18n-aria]").forEach(function (element) {
      element.setAttribute("aria-label", t(element.getAttribute("data-i18n-aria")));
    });
    document.documentElement.setAttribute("lang", current);
  }

  function setLang(code) {
    current = STRINGS[code] ? code : "en";
    apply();
    try { localStorage.setItem("smlz-lang", current); } catch (error) { /* private mode */ }
    document.dispatchEvent(new CustomEvent("smlz:lang", { detail: { lang: current } }));
    return current;
  }

  function guess() {
    try {
      var stored = localStorage.getItem("smlz-lang");
      if (stored) return stored;
    } catch (error) { /* private mode */ }
    var nav = (navigator.language || "en").toLowerCase();
    if (nav.indexOf("hi") === 0) return "hi";
    if (nav.indexOf("gu") === 0) return "gu";
    return "en";
  }

  root.I18N = {
    /* The table itself, so a check can compare the languages and the page's keys
       without parsing this file. */
    strings: STRINGS,
    t: t,
    apply: apply,
    setLang: setLang,
    guess: guess,
    lang: function () { return current; },
    languages: LANGUAGES
  };
})(window);
