// Emergency: turn off two-step sign-in if you've lost your phone AND your recovery codes.
// Run on the server:  sudo docker exec oldworld node scripts/disable-2fa.js
process.chdir(require('node:path').join(__dirname, '..'));
require('../src/twofactor').disable();
console.log('Two-step sign-in is now off. Sign in with your password, then set it up again under Settings.');
