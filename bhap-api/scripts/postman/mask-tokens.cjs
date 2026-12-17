// Mengganti token asli di contoh respons dengan placeholder <accessToken>/<refreshToken>.
const fs = require('fs');
const file = process.argv[2];
const c = JSON.parse(fs.readFileSync(file, 'utf8'));
let masked = 0;
const walk = (items) =>
  items.forEach((i) => {
    if (i.item) return walk(i.item);
    for (const ex of i.response ?? []) {
      if (typeof ex.body !== 'string' || !ex.body.trim().startsWith('{')) continue;
      let body;
      try { body = JSON.parse(ex.body); } catch { continue; }
      const visit = (o) => {
        if (!o || typeof o !== 'object') return;
        for (const k of Object.keys(o)) {
          if (/^(accessToken|refreshToken|token|idToken)$/.test(k) && typeof o[k] === 'string' && !o[k].startsWith('<') && !o[k].startsWith('{{')) {
            o[k] = `<${k}>`;
            masked++;
          } else visit(o[k]);
        }
      };
      visit(body);
      ex.body = JSON.stringify(body, null, 2);
      // header Set-Cookie di contoh juga bisa membawa refresh token
      ex.header = (ex.header ?? []).filter((h) => !/^set-cookie$/i.test(h.key));
    }
  });
walk(c.item);
fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
console.log('masked', masked);
