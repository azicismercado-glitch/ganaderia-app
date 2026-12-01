// Sirve la definición del formulario al navegador y al formulario offline.
//
// La definición tiene funciones adentro (condiciones de visibilidad y
// cálculos), así que no se puede mandar como JSON: se manda el código fuente
// de /form envuelto para que ande en el navegador. Así la pantalla, el
// offline, el PDF y la planilla leen SIEMPRE la misma definición y no se
// pueden desincronizar.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'form');
const MODULOS = ['parametros', 'definicion', 'motor', 'render'];

function bundle() {
  let out = '/* Generado desde /form — no editar a mano. */\n(function(){\nvar __m={};\n' +
    "function __req(p){var k=p.replace(/^\\.\\//,'').replace(/\\.js$/,'');" +
    "if(!__m[k])throw new Error('Módulo del formulario no encontrado: '+p);return __m[k];}\n";
  for (const nombre of MODULOS) {
    const src = fs.readFileSync(path.join(DIR, nombre + '.js'), 'utf8');
    out += `__m['${nombre}']=(function(){var module={exports:{}};var exports=module.exports;var require=__req;\n`;
    out += src;
    out += `\nreturn module.exports;})();\n`;
  }
  out += 'window.FORM={PARAM:__m.parametros,DEF:__m.definicion,MOTOR:__m.motor,RENDER:__m.render};\n})();\n';
  return out;
}

module.exports = { bundle };
