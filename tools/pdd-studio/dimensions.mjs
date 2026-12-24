import {readFileSync} from 'node:fs';

const game=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const car=game.match(/\bconst CAR\s*=\s*\{([^}]+)\}/)?.[1]||'';
const length=Number(car.match(/\blength:\s*([\d.]+)/)?.[1]);
const width=Number(car.match(/\bwidth:\s*([\d.]+)/)?.[1]);
const lane=Number(game.match(/\bconst LANE_W\s*=\s*([\d.]+)/)?.[1]);
if(!(length>width&&lane>width&&width>0))throw Error('Проверь размеры машины и полосы в игре.');
export default {length,width,lane};
