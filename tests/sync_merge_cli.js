// Слияние двух наборов карточек теми же функциями, что в приложении (src/app.js). stdin: {"a":[...],"b":[...]} → stdout: [...]
const fs = require('fs'), path = require('path');
const s = fs.readFileSync(path.join(__dirname, '..', 'src/app.js'), 'utf8');
const a = s.indexOf('  var Jx = (e) => {'), b = s.indexOf('  var Yi = (e, t) =>');
eval(s.slice(a, b) + '; global.Gd = Gd;');
const inp = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(Gd({ kids: inp.a, del: {} }, { kids: inp.b, del: {} }).kids));
