import type { LocalizedString } from '../types/portfolio';

export const translations = {
  nav: {
    home: { id: 'Beranda', en: 'Home' },
    projects: { id: 'Proyek', en: 'Projects' },
    skills: { id: 'Keahlian', en: 'Skills' },
    contact: { id: 'Kontak', en: 'Contact' },
    themeDark: { id: 'Beralih ke mode terang', en: 'Switch to light mode' },
    themeLight: { id: 'Beralih ke mode gelap', en: 'Switch to dark mode' },
    switchLanguage: { id: 'Ganti bahasa', en: 'Switch language' },
    switchTheme: { id: 'Ganti tema mitologi', en: 'Switch mythology theme' },
    summonRival: { id: 'Panggil lawan AI', en: 'Summon AI rival' },
    dismissRival: { id: 'Hentikan duel', en: 'End duel' },
    duelActive: { id: 'Duel Aktif', en: 'Duel Active' },
    arenaModeOn: { id: 'Mode Arena layar penuh', en: 'Full-screen Arena mode' },
    arenaModeOff: { id: 'Tampilkan panel konten', en: 'Show content panel' },
    arenaLabel: { id: 'Arena', en: 'Arena' },
    lockTaiji: { id: 'Kunci formasi melingkar Yin-Yang', en: 'Lock circular Yin-Yang formation' },
    unlockTaiji: { id: 'Lepas formasi melingkar Yin-Yang', en: 'Release circular Yin-Yang formation' }
  },
  hero: {
    greeting: { id: 'Halo, saya', en: 'Hello, I am' },
    role: {
      id: 'Full-Stack Web & Applied AI Developer',
      en: 'Full-Stack Web & Applied AI Developer'
    },
    bio: {
      id: 'Fresh Graduate dari Universitas Negeri Semarang dengan fokus pada pengembangan web full-stack dan integrasi AI terapan. Berpengalaman membangun aplikasi end-to-end menggunakan Laravel, FastAPI, dan Vue.js—mulai dari sistem berbasis Computer Vision (YOLOv8, FaceNet), aplikasi RAG, hingga otomasi webhook.',
      en: 'Fresh graduate from Universitas Negeri Semarang focused on full-stack web development and applied AI integration. Experienced in building end-to-end applications with Laravel, FastAPI, and Vue.js—ranging from Computer Vision systems (YOLOv8, FaceNet) and RAG applications to webhook-based automation.'
    },
    viewProjects: { id: 'Lihat Proyek Saya', en: 'View My Projects' },
    downloadCv: { id: 'Unduh CV', en: 'Download CV' }
  },
  projects: {
    title: { id: 'Proyek Pilihan', en: 'Selected Projects' },
    subtitle: {
      id: 'Berikut adalah beberapa proyek pilihan yang menunjukkan keahlian dan minat saya.',
      en: 'Here are selected projects showcasing my skills and technical interests.'
    },
    sourceCode: { id: 'Kode Sumber', en: 'Source Code' },
    prev: { id: 'Proyek sebelumnya', en: 'Previous project' },
    next: { id: 'Proyek berikutnya', en: 'Next project' }
  },
  skills: {
    title: { id: 'Keahlian & Teknologi', en: 'Skills & Technologies' },
    subtitle: {
      id: 'Teknologi dan alat yang terbukti digunakan dalam proyek-proyek yang saya kembangkan.',
      en: 'Technologies and tools proven and applied in the projects I have developed.'
    }
  },
  contact: {
    title: { id: 'Mari Terhubung', en: 'Get in Touch' },
    subtitle: {
      id: 'Saya selalu terbuka untuk diskusi, kolaborasi, atau peluang baru.',
      en: 'I am always open to discussions, collaborations, or new opportunities.'
    },
    button: { id: 'Kirim Email', en: 'Send Email' }
  },
  footer: {
    arenaViewHint: {
      id: 'Mode Arena — klik ikon mata atau menu untuk kembali',
      en: 'Arena Mode — click the eye icon or any menu link to return'
    }
  }
} as const;

export const personalInfo = {
  nama: 'Nanda Willy Atmaja',
  email: 'Justturtle30@students.unnes.ac.id',
  cvUrl: 'https://drive.google.com/file/d/1LbcVmTRIcsnJLWUIXpECe6zi2pdWYbG3/view?usp=drive_link'
};
