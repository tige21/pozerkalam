import battery from './battery.jpg';
import starter from './starter.jpg';
import pressure from './pressure.jpg';
import JumpStart from './JumpStart.astro';
import Starter from './Starter.astro';
import Tyres from './Tyres.astro';

const entries = [
  {
    slug: 'kak-prikurit-mashinu',
    topic: 'Аккумулятор',
    title: 'Как прикурить машину в мороз',
    description: 'Куда поставить последний зажим и когда провода лучше убрать. Разбираем на примере Volvo S60 2014 года.',
    image: battery,
    alt: 'Аккумулятор и пусковые провода на снегу',
    Body: JumpStart,
  },
  {
    slug: 'mashina-ne-zavoditsya-shchelchki',
    topic: 'Диагностика',
    title: 'Машина не заводится. Один щелчок или целая серия?',
    description: 'Что подскажет звук при запуске и как описать поломку мастеру за полминуты.',
    image: starter,
    alt: 'На приборной панели горит красный значок аккумулятора',
    Body: Starter,
  },
  {
    slug: 'davlenie-v-shinah-zimoy',
    topic: 'Шины',
    title: 'Почему лампа давления в шинах гаснет по дороге',
    description: 'Утром горел жёлтый значок, а у шиномонтажа исчез. Как проверить колёса после морозной ночи.',
    image: pressure,
    alt: 'Колесо в снегу и жёлтый индикатор давления в шинах',
    Body: Tyres,
  },
];

export const articles = entries.map(({ image, alt, ...entry }) => ({
  ...entry,
  path: `/stati/${entry.slug}/`,
  cover: { src: image.src, alt, width: image.width, height: image.height },
}));
