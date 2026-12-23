// ONE place to edit. Everything on the website that links to the apps reads this file (home page buttons, QR codes, runserv.org/app).
//
// 1) STORE links: leave "" until the app is live in the store. While empty, the badge shows "Coming soon".
// 2) PREVIEW links: a test version people can install from the website today.
//      Android: the link to the APK from your "eas build --profile preview-customer / preview-driver" build page
//               (or any file you host yourself, e.g. https://runserv.org/downloads/runserv-preview.apk).
//      iPhone:  your TestFlight public link (https://testflight.apple.com/join/XXXXXXXX). iPhones cannot install a loose file,
//               so TestFlight is the only way to share an iPhone preview.
//    Leave "" to hide a preview button.
window.RS_STORES={
  iosCustomer:"", androidCustomer:"", iosDriver:"", androidDriver:"",
  previewAndroidCustomer:"https://expo.dev/accounts/dgeemedia/projects/runserv/builds/a4cbaaa8-9fa9-4a1f-8db6-3fa0cc250684",
  previewIosCustomer:"",
  previewAndroidDriver:"https://expo.dev/accounts/dgeemedia/projects/runserv-driver/builds/8816c05c-d969-455e-8b6e-f8abbfea98ad",
  previewIosDriver:""
};
