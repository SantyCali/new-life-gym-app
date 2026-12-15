// GIFs y videos de los ejercicios.
//
// Desde diciembre 2026 se usan los que compró el gym para la app: GIFs (fondo
// blanco, músculo en rojo) y videos de técnica (fondo oscuro, muñeco 3D que
// muestra lo que está bien y lo que está mal). Están en el hosting de Firebase
// (la carpeta admin-web/public/ejercicios, que NO va a GitHub: el repo es
// público y el material es pago). Se suben con el deploy del panel web.
//  - gif/<id>.gif : el GIF del ejercicio (tarjeta y "Ver Técnica" sin video).
//  - img/<id>.jpg : primer cuadro del GIF, chiquito, para las listas.
//  - video/<id>.mp4 : el video de "Ver Técnica" (no todos tienen).
// Para cambiar uno: reemplazar el archivo con el mismo nombre, subir VERSION
// (si no, los celulares siguen con el de antes por una semana) y publicar.
const MEDIA = 'https://new-life-app-f951c.web.app/ejercicios';
const VERSION = 2;
// Los videos tienen su propia versión: en la 3 se les sacó el logo del final.
const VERSION_VIDEO = 3;

// Ejercicios que tienen GIF nuevo.
const CON_GIF = new Set([
  'pecho_01', 'pecho_02', 'pecho_03', 'pecho_04', 'pecho_05', 'pecho_06',
  'pecho_07', 'pecho_08', 'pecho_09', 'pecho_10', 'pecho_11', 'espalda_01',
  'espalda_02', 'espalda_03', 'espalda_04', 'espalda_05', 'espalda_06', 'espalda_07',
  'espalda_08', 'espalda_09', 'espalda_10', 'espalda_11', 'espalda_12', 'hombros_01',
  'hombros_02', 'hombros_03', 'hombros_04', 'hombros_05', 'hombros_06', 'hombros_07',
  'hombros_08', 'hombros_09', 'hombros_10', 'hombros_11', 'biceps_01', 'biceps_02',
  'biceps_03', 'biceps_04', 'biceps_05', 'biceps_06', 'biceps_07', 'triceps_01',
  'triceps_02', 'triceps_03', 'triceps_04', 'triceps_05', 'triceps_06', 'triceps_07',
  'triceps_08', 'triceps_09', 'piernas_01', 'piernas_02', 'piernas_03', 'piernas_04',
  'piernas_05', 'piernas_06', 'piernas_07', 'piernas_08', 'piernas_09', 'piernas_10',
  'piernas_11', 'piernas_12', 'piernas_13', 'piernas_14', 'piernas_15', 'piernas_16',
  'piernas_17', 'core_01', 'core_02', 'core_03', 'core_04', 'core_05',
  'core_06', 'core_07', 'core_08', 'core_09', 'core_10', 'core_11',
  'core_12', 'core_13', 'core_14', 'core_15', 'core_16', 'core_17',
  'core_18', 'gluteos_01', 'gluteos_02', 'gluteos_03', 'gluteos_04', 'gluteos_05',
  'gluteos_06', 'gluteos_07', 'cardio_01', 'cardio_02', 'cardio_06', 'cardio_07',
  'cardio_08',
  // Calistenia y funcional (10/12/2026).
  'calistenia_01', 'calistenia_02', 'calistenia_03', 'calistenia_04', 'calistenia_05', 'calistenia_06',
  'calistenia_07', 'calistenia_08', 'calistenia_09', 'calistenia_10', 'calistenia_11', 'calistenia_12',
  'calistenia_13', 'calistenia_14', 'calistenia_15', 'calistenia_16', 'calistenia_17', 'calistenia_18',
  'calistenia_19', 'calistenia_20', 'calistenia_21', 'calistenia_22', 'calistenia_23', 'calistenia_24',
  'calistenia_25', 'calistenia_26', 'calistenia_27', 'calistenia_28', 'calistenia_29', 'calistenia_30',
  'calistenia_31', 'calistenia_32', 'calistenia_33', 'calistenia_34', 'calistenia_35', 'calistenia_36',
  'calistenia_37', 'calistenia_38', 'calistenia_39', 'calistenia_40', 'calistenia_41', 'calistenia_42',
  'funcional_01', 'funcional_02', 'funcional_03', 'funcional_04', 'funcional_05', 'funcional_06',
  'funcional_07', 'funcional_08', 'funcional_09', 'funcional_10', 'funcional_11', 'funcional_12',
  'funcional_13', 'funcional_14',
]);

// Ejercicios que tienen video de técnica.
const CON_VIDEO = new Set([
  'pecho_01', 'pecho_02', 'pecho_03', 'pecho_05', 'pecho_07', 'pecho_09',
  'pecho_10', 'espalda_01', 'espalda_02', 'espalda_03', 'espalda_04', 'espalda_05',
  'espalda_06', 'espalda_07', 'espalda_08', 'espalda_09', 'espalda_10', 'espalda_11',
  'espalda_12', 'hombros_01', 'hombros_03', 'hombros_05', 'hombros_06', 'hombros_08',
  'hombros_10', 'biceps_03', 'biceps_04', 'biceps_05', 'triceps_01',
  'triceps_02', 'triceps_03', 'triceps_04', 'triceps_06', 'triceps_07', 'triceps_08', 'triceps_09', 'piernas_03',
  'piernas_05', 'piernas_06', 'piernas_07', 'piernas_08', 'piernas_10', 'piernas_14',
  'piernas_15', 'piernas_16', 'piernas_17', 'core_04', 'core_11', 'core_12', 'core_18',
  'gluteos_01', 'gluteos_02', 'gluteos_04', 'gluteos_06', 'cardio_06',
  'calistenia_02', 'calistenia_11',
]);

// De recuerdo: los GIFs que se usaban antes, de hasaneyldrm/exercises-dataset
// (GitHub, por jsDelivr). Solo se usan para los ejercicios sin GIF nuevo (remo
// ergómetro, escalera y elíptica). Cada uno: [datasetId, mediaId].
const CDN = 'https://cdn.jsdelivr.net/gh/hasaneyldrm/exercises-dataset@main';

const DATASET_VIEJO = {
  // ── PECHO ──────────────────────────────────────────────────────────
  pecho_01: ['0025', 'EIeI8Vf'],  // barbell bench press
  pecho_02: ['0047', '3TZduzM'],  // barbell incline bench press
  pecho_03: ['3216', '7E06s6d'],  // chest tap push-up
  pecho_04: ['0319', 'ESOd5Pl'],  // dumbbell incline fly (apertura 45°)
  pecho_05: ['0308', 'yz9nUhF'],  // dumbbell fly
  pecho_06: ['0375', '9XjtHvS'],  // dumbbell pullover
  pecho_07: ['1262', 'w4dLzSx'],  // cable one arm decline chest fly
  pecho_08: ['0335', 'xMjBKwn'],  // dumbbell lateral to front raise
  pecho_09: ['0251', '9WTm7dq'],  // chest dip (fondos)
  pecho_10: ['0596', 'v3xmPAR'],  // lever seated fly (mariposa)
  pecho_11: ['0033', 'GrO65fd'],  // barbell decline bench press

  // ── ESPALDA ────────────────────────────────────────────────────────
  espalda_01: ['2330', 'LEprlgG'], // cable lat pulldown full ROM
  espalda_02: ['0198', 'RVwzP10'], // cable pulldown
  espalda_03: ['0239', 'Tq6gbK6'], // cable straight back seated row (remo bajo)
  espalda_04: ['0293', 'BJ0Hz5L'], // dumbbell bent over row
  espalda_05: ['0651', '0V2YQjW'], // pull-up neutral grip
  espalda_06: ['1349', 'BgljGjd'], // lever reverse t-bar row
  espalda_07: ['0180', 'hvV79Si'], // cable low seated row (remo con barra polea)
  espalda_08: ['0489', 'zhMwOwE'], // hyperextension
  espalda_09: ['0238', 'x69MAlq'], // cable straight arm pulldown
  espalda_10: ['0237', 'DT14T9T'], // cable straight arm pulldown (rope)
  espalda_11: ['0027', 'eZyBC3j'], // barbell bent over row
  espalda_12: ['0203', 'wqNPGCg'], // cable rear delt row with rope (face pull)

  // ── HOMBROS ────────────────────────────────────────────────────────
  hombros_01: ['0334', 'DsgkuIt'], // dumbbell lateral raise
  hombros_02: ['0310', '3eGE2JC'], // dumbbell front raise
  hombros_03: ['0380', 'v1qBec9'], // dumbbell rear lateral raise
  hombros_04: ['2137', 'Xy4jlWA'], // dumbbell arnold press
  hombros_05: ['0091', 'kTbSH9h'], // barbell seated overhead press
  hombros_06: ['0405', 'znQUdHY'], // dumbbell seated shoulder press
  hombros_07: ['0235', 'FWdVhcW'], // cable shoulder external rotation
  hombros_08: ['0406', 'NJzBsGJ'], // dumbbell shrug
  hombros_09: ['0120', 'UDlhcO8'], // barbell upright row
  hombros_10: ['0406', 'NJzBsGJ'], // dumbbell shrug
  hombros_11: ['0747', 'Gpn4ADc'], // smith behind neck press

  // ── BÍCEPS ─────────────────────────────────────────────────────────
  biceps_01: ['0031', '25GPyDY'],  // barbell curl
  biceps_02: ['0165', 'HPlPoQA'],  // cable hammer curl (with rope)
  biceps_03: ['0285', 'BU15nH4'],  // dumbbell alternate biceps curl
  biceps_04: ['0297', 'gvsWLQw'],  // dumbbell concentration curl
  biceps_05: ['0070', 'qOgPVf6'],  // barbell preacher curl
  biceps_06: ['1636', 'wDUqY2u'],  // cable overhead curl (hércules)
  biceps_07: ['0312', '2NpxjC1'],  // dumbbell hammer curl v.2 (curl martillo)

  // ── TRÍCEPS ────────────────────────────────────────────────────────
  triceps_01: ['0241', 'gAwDzB3'], // cable triceps pushdown v-bar
  triceps_02: ['0201', '3ZflifB'], // cable pushdown (no hay con barra W: la más parecida)
  triceps_03: ['0201', '3ZflifB'], // cable pushdown
  triceps_04: ['0814', 'X6C6i5Y'], // triceps dip
  triceps_05: ['0030', 'J6Dx1Mu'], // barbell close-grip bench press
  triceps_06: ['1739', 'Gi2BXfK'], // dumbbell standing tricep kickback
  triceps_07: ['0060', 'h8LFzo9'], // barbell skull crusher
  triceps_08: ['0453', 'iaapw0g'], // ez barbell seated triceps extension
  triceps_09: ['0194', '2IxROQ1'], // cable overhead triceps extension rope (extensiones sobre cabeza)

  // ── PIERNAS ────────────────────────────────────────────────────────
  piernas_01: ['1391', 'ykHcWme'], // sled calf press on leg press
  piernas_02: ['0594', 'bOOdeyc'], // lever seated calf raise
  piernas_03: ['0605', 'ykUOVze'], // lever standing calf raise
  piernas_04: ['0582', 'nnmCTLN'], // lever kneeling leg curl
  piernas_05: ['2287', 'V07qpXy'], // lever alternate leg press
  piernas_06: ['0043', 'qXTaZnJ'], // barbell full squat
  piernas_07: ['0336', 'RRWFUcw'], // dumbbell lunge
  piernas_08: ['0585', 'my33uHU'], // lever leg extension
  piernas_09: ['0586', '17lJ1kr'], // lever lying leg curl
  piernas_10: ['0597', 'CHpahtl'], // lever seated hip abduction
  piernas_11: ['0598', 'oHsrypV'], // lever seated hip adduction
  piernas_12: ['0114', 'Kxquu2E'], // barbell step-up
  piernas_13: ['2286', 'OPqShYN'], // lever hip extension
  piernas_14: ['1409', 'qKBpF7I'], // barbell glute bridge
  piernas_15: ['0032', 'ila4NZS'], // barbell deadlift
  piernas_16: ['0586', '17lJ1kr'], // lever lying leg curl (curl femoral tumbado)
  piernas_17: ['0085', 'wQ2c4XD'], // barbell romanian deadlift

  // ── CORE ───────────────────────────────────────────────────────────
  core_01: ['0001', '2gPfomN'],   // 3/4 sit-up
  core_02: ['0274', 'TFqbd8t'],   // crunch floor
  core_03: ['0044', 'XlZ4lAC'],   // barbell good morning
  core_04: ['0489', 'zhMwOwE'],   // hyperextension
  core_05: ['0872', 'nCU1Ekp'],   // reverse crunch
  core_06: ['0011', '03lzqwk'],   // assisted hanging knee raise
  core_07: ['0472', 'I3tsCnC'],   // hanging leg raise
  core_08: ['0407', 'IpONWYv'],   // dumbbell side bend
  core_09: ['3204', 'NAkmgdx'],   // arms overhead full sit-up
  core_10: ['1495', 'cJgSTmh'],   // oblique crunch
  core_11: ['2135', 'VBAWRPG'],   // weighted front plank
  core_12: ['0857', 'NAgVB3t'],   // wheel rollerout kneeling (rueda abdominal)
  core_13: ['0212', '8xUv4J7'],   // cable seated crunch (crunch en máquina)
  core_14: ['0687', 'XVDdcoj'],   // russian twist
  core_15: ['0705', 'RKjH6Lt'],   // side bridge v. 2 (plancha lateral)
  core_16: ['0972', 'tZkGYZ9'],   // band bicycle crunch (bicicleta abdominal)
  core_17: ['0620', 'WhuFnR7'],   // lying leg raise flat bench (tijeras)
  core_18: ['0175', 'WW95auq'],   // cable kneeling crunch (encogimientos en polea)

  // ── GLÚTEOS ────────────────────────────────────────────────────────
  gluteos_01: ['1409', 'qKBpF7I'], // barbell glute bridge (hip thrust)
  gluteos_02: ['3142', 'dzz6BiV'], // smith sumo squat
  gluteos_03: ['3561', 'GibBPPg'], // glute bridge march
  gluteos_04: ['0410', 'qx4fgX7'], // dumbbell single leg split squat (búlgara)
  gluteos_05: ['0228', 'Kpajagk'], // cable standing hip extension
  gluteos_06: ['1427', 'mQ1tBXn'], // straight leg outer hip abductor
  gluteos_07: ['0228', 'Kpajagk'], // cable standing hip extension (patada de glúteo)

  // ── CARDIO ─────────────────────────────────────────────────────────
  cardio_01: ['3666', 'rjiM4L3'], // walking on incline treadmill
  cardio_02: ['0798', 'a8VDgLw'], // stationary bike walk
  cardio_03: ['1350', '7I6LNUG'], // lever seated row (no hay máquina de remo: la más parecida)
  cardio_04: ['2311', 'j9Q5crt'], // walking on stepmill
  cardio_05: ['2141', 'rjtuP6X'], // walk elliptical cross trainer
  cardio_06: ['1160', 'dK9394r'], // burpee
  cardio_07: ['2612', 'e1e76I2'], // jump rope
  cardio_08: ['3666', 'rjiM4L3'], // walking on incline treadmill
};

const FALLBACK_IMG = 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=640&h=360&fit=crop&auto=format&q=80';

const idDe = (exercise) => exercise?.exerciseId ?? exercise?.id;

// GIF animado (tarjeta del ejercicio y detalle).
export function getExerciseGif(exercise) {
  const key = idDe(exercise);
  if (CON_GIF.has(key)) return `${MEDIA}/gif/${key}.gif?v=${VERSION}`;
  const e = DATASET_VIEJO[key];
  if (!e) return null;
  return `${CDN}/videos/${e[0]}-${e[1]}.gif`;
}

// Imagen fija y liviana (listas con muchos ejercicios).
export function getExerciseImage(exercise) {
  const key = idDe(exercise);
  if (CON_GIF.has(key)) return `${MEDIA}/img/${key}.jpg?v=${VERSION}`;
  const e = DATASET_VIEJO[key];
  if (!e) return FALLBACK_IMG;
  return `${CDN}/images/${e[0]}-${e[1]}.jpg`;
}

// Video de técnica ("Ver Técnica"), o null si ese ejercicio no tiene.
export function getExerciseVideo(exercise) {
  const key = idDe(exercise);
  return CON_VIDEO.has(key) ? `${MEDIA}/video/${key}.mp4?v=${VERSION_VIDEO}` : null;
}
