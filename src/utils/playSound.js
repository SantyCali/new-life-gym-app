import { Audio } from 'expo-av';

const GYM_SOUND = require('../../assets/sounds/gym.wav');
const LEVELUP_SOUND = require('../../assets/sounds/levelup.wav');
const LOGRO_SOUND = require('../../assets/sounds/updatepelgo-success.mp3');
// Campana dorada en cascada (3,6 s): meta diaria de pasos cumplida (anillo
// dorado de Inicio). Sintetizada: arpegio de campanitas que sube y una lluvia
// de brillitos que cae.
const META_SOUND = require('../../assets/sounds/meta.wav');

// Antes cada sonido se cargaba de cero cada vez que sonaba (modo de audio +
// leer el archivo), y en el celular eso podía tardar segundos: el cartel
// "¡Estás en el gym!" salía tarde y el sonido después. Ahora el modo de audio
// se pone una sola vez y cada sonido queda cargado para la próxima (se
// rebobina y vuelve a sonar al toque).
let modoAudio = null;
function prepararModo() {
  if (!modoAudio) modoAudio = Audio.setAudioModeAsync({ playsInSilentModeIOS: true }).catch(() => { modoAudio = null; });
  return modoAudio;
}

const cargados = new Map(); // archivo → promesa del sonido cargado
function cargar(source) {
  if (!cargados.has(source)) {
    const p = prepararModo()
      .then(() => Audio.Sound.createAsync(source, { shouldPlay: false, volume: 1.0 }))
      .then(({ sound }) => sound)
      .catch((e) => { cargados.delete(source); throw e; });
    cargados.set(source, p);
  }
  return cargados.get(source);
}

async function play(source) {
  try {
    const sound = await cargar(source);
    await sound.replayAsync();
  } catch {
    // Si el sonido cargado quedó inválido (p. ej. el sistema liberó el audio),
    // se descarta y se prueba una vez cargándolo de nuevo.
    try {
      cargados.delete(source);
      const sound = await cargar(source);
      await sound.replayAsync();
    } catch { }
  }
}

// Para que suene sin demora la primera vez (se llama cuando ya se sabe que
// va a hacer falta, p. ej. al detectar que la persona está en el gym).
export const precargarSonidoGym = () => { cargar(GYM_SOUND).catch(() => {}); };

export const playGymSound = () => play(GYM_SOUND);
export const playLevelUpSound = () => play(LEVELUP_SOUND);
export const playLogroSound = () => play(LOGRO_SOUND);
export const playMetaSound = () => play(META_SOUND);
