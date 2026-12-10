import {stations} from '@neaps/tide-database';
import fs from 'fs';
const seen=new Set();
const out=stations.filter(s=>s.country==='France'&&s.type==='reference'&&s.latitude>41&&s.latitude<51.5&&s.longitude>-5.5&&s.longitude<10&&s.harmonic_constituents?.length)
 .filter(s=>{if(seen.has(s.name))return false;seen.add(s.name);return true})
 .map(s=>({id:s.id,name:s.name,latitude:s.latitude,longitude:s.longitude,region:s.region,country:s.country,timezone:s.timezone,type:s.type,chart_datum:s.chart_datum,datums:s.datums,harmonic_constituents:s.harmonic_constituents.map(c=>({name:c.name,amplitude:+c.amplitude.toFixed(4),phase:+c.phase.toFixed(2)})),source:{name:s.source.name,id:s.source.id},license:s.license,disclaimers:s.disclaimers}));
fs.writeFileSync('src/stations.json',JSON.stringify(out));
console.log(out.length, (fs.statSync('src/stations.json').size/1024).toFixed(0)+'KB');
console.log(out.filter(s=>s.disclaimers&&s.disclaimers!=='No obvious issues').map(s=>s.name+': '+s.disclaimers).join('\n'));
