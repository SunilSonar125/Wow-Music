/**
 * Curated Global & Indian Singers Directory across all 15 supported languages.
 * Selecting any singer triggers live online song lookup via /api/online/search,
 * and users can search ANY singer worldwide beyond this curated list.
 */

const SINGER_GROUPS = [
  {
    language: 'Hindi',
    country: 'India',
    color: '#FF6B35',
    names: [
      'Arijit Singh', 'Shreya Ghoshal', 'Atif Aslam', 'Lata Mangeshkar',
      'Kishore Kumar', 'Sonu Nigam', 'Alka Yagnik', 'A.R. Rahman',
      'Jubin Nautiyal', 'Neha Kakkar', 'Darshan Raval', 'Sunidhi Chauhan',
      'KK', 'Armaan Malik', 'Shaan', 'Kumar Sanu',
    ],
  },
  {
    language: 'Nepali',
    country: 'Nepal',
    color: '#E11D48',
    names: [
      'Narayan Gopal', 'Sajjan Raj Vaidya', 'Swoopna Suman', 'Bartika Eam Rai',
      'Nitesh Jung Kunwar', 'Bipul Chettri', 'Trishna Gurung', 'Melina Rai',
      'Pramod Kharel', 'Indira Joshi', 'Wangden Sherpa', 'Kuma Sagar',
    ],
  },
  {
    language: 'Punjabi',
    country: 'India',
    color: '#F59E0B',
    names: [
      'Diljit Dosanjh', 'Sidhu Moose Wala', 'Karan Aujla', 'AP Dhillon',
      'Shubh', 'Gurdas Maan', 'Amrinder Gill', 'Harrdy Sandhu',
      'B Praak', 'Guru Randhawa', 'Talwiinder', 'Arjan Dhillon',
    ],
  },
  {
    language: 'Tamil',
    country: 'India',
    color: '#EC4899',
    names: [
      'Anirudh Ravichander', 'A.R. Rahman', 'Ilaiyaraaja', 'S.P. Balasubrahmanyam',
      'Sid Sriram', 'Yuvan Shankar Raja', 'K.S. Chithra', 'Dhanush',
      'Harris Jayaraj', 'Chinmayi Sripada',
    ],
  },
  {
    language: 'Telugu',
    country: 'India',
    color: '#00C9FF',
    names: [
      'Devi Sri Prasad', 'Thaman S', 'Sid Sriram', 'S.P. Balasubrahmanyam',
      'Anurag Kulkarni', 'Armaan Malik', 'Mangli', 'Ram Miriyala',
      'Kala Bhairava', 'Geetha Madhuri',
    ],
  },
  {
    language: 'Bengali',
    country: 'India',
    color: '#10B981',
    names: [
      'Arijit Singh', 'Kishore Kumar', 'Hemanta Mukherjee', 'Shreya Ghoshal',
      'Anupam Roy', 'Nachiketa', 'Iman Chakraborty', 'Lopamudra Mitra',
    ],
  },
  {
    language: 'Marathi',
    country: 'India',
    color: '#F97316',
    names: [
      'Ajay-Atul', 'Lata Mangeshkar', 'Asha Bhosle', 'Shreya Ghoshal',
      'Avadhoot Gupte', 'Mahesh Kale', 'Bela Shende', 'Adarsh Shinde',
    ],
  },
  {
    language: 'Malayalam',
    country: 'India',
    color: '#14B8A6',
    names: [
      'K.J. Yesudas', 'K.S. Chithra', 'Vineeth Sreenivasan', 'Sithara Krishnakumar',
      'Haricharan', 'Vidhu Prathap', 'Job Kurian', 'Shreya Ghoshal',
    ],
  },
  {
    language: 'English',
    country: 'Global',
    color: '#1DB954',
    names: [
      'Taylor Swift', 'Ed Sheeran', 'The Weeknd', 'Drake',
      'Billie Eilish', 'Bruno Mars', 'Adele', 'Justin Bieber',
      'Dua Lipa', 'Coldplay', 'Ariana Grande', 'Eminem',
    ],
  },
  {
    language: 'Korean',
    country: 'South Korea',
    color: '#A855F7',
    names: [
      'BTS', 'BLACKPINK', 'IU', 'Jungkook',
      'Stray Kids', 'NewJeans', 'TWICE', 'SEVENTEEN',
      'PSY', 'Taeyeon',
    ],
  },
  {
    language: 'Spanish',
    country: 'Latin America',
    color: '#EF4444',
    names: [
      'Bad Bunny', 'Shakira', 'J Balvin', 'Daddy Yankee',
      'Karol G', 'Enrique Iglesias', 'Rosalia', 'Maluma',
      'Peso Pluma', 'Luis Fonsi',
    ],
  },
  {
    language: 'Japanese',
    country: 'Japan',
    color: '#FB7185',
    names: [
      'YOASOBI', 'Kenshi Yonezu', 'Fujii Kaze', 'Ado',
      'RADWIMPS', 'Hikaru Utada', 'LiSA', 'Official Hige Dandism',
      'Aimyon',
    ],
  },
  {
    language: 'French',
    country: 'France',
    color: '#6366F1',
    names: [
      'Stromae', 'Indila', 'Aya Nakamura', 'Zaz',
      'Edith Piaf', 'Gims', 'Angele', 'David Guetta',
    ],
  },
  {
    language: 'Arabic',
    country: 'Middle East',
    color: '#D97706',
    names: [
      'Amr Diab', 'Fairuz', 'Nancy Ajram', 'Elissa',
      'Saad Lamjarred', 'Umm Kulthum', 'Tamer Hosny', 'Mohamed Hamaki',
    ],
  },
  {
    language: 'Portuguese',
    country: 'Brazil',
    color: '#22C55E',
    names: [
      'Anitta', 'Jorge Ben Jor', 'Gusttavo Lima', 'Marilia Mendonca',
      'Caetano Veloso', 'Alok', 'Seu Jorge', 'Marisa Monte',
    ],
  },
];

export const SINGERS_DIRECTORY = SINGER_GROUPS.flatMap((group) => (
  group.names.map((name, idx) => ({
    id: `sgr-${group.language.toLowerCase()}-${idx + 1}`,
    name,
    language: group.language,
    country: group.country,
    accentColor: group.color,
    artSeed: (name.length * 17 + idx * 13) % 97 + 3,
  }))
));

export function filterSingers({ language = '', country = '', q = '' } = {}) {
  const l = language.trim().toLowerCase();
  const c = country.trim().toLowerCase();
  const query = q.trim().toLowerCase();
  const items = SINGERS_DIRECTORY.filter((s) => {
    const matchL = !l || s.language.toLowerCase() === l;
    const matchC = !c || s.country.toLowerCase() === c;
    const matchQ = !query ||
      s.name.toLowerCase().includes(query) ||
      s.language.toLowerCase().includes(query) ||
      s.country.toLowerCase().includes(query);
    return matchL && matchC && matchQ;
  });
  const countries = [...new Set(SINGERS_DIRECTORY.map((s) => s.country))];
  const languages = [...new Set(SINGERS_DIRECTORY.map((s) => s.language))];
  return { singers: items, total: items.length, countries, languages };
}
