/** Fictional Somali-style names. Combinations are generated, never taken from real people. */
const MALE = ['Abdirahman', 'Abdullahi', 'Mohamed', 'Ahmed', 'Hassan', 'Hussein', 'Ismail', 'Yusuf', 'Omar', 'Ali', 'Farah', 'Liban', 'Warsame', 'Abshir', 'Mustafe', 'Bashir', 'Jama', 'Guled', 'Nuh', 'Idris', 'Said', 'Osman', 'Khalid', 'Ibrahim', 'Abdiwali', 'Hanad', 'Samatar', 'Cabdi', 'Mahad', 'Zakariye', 'Salad', 'Dahir', 'Kaafi', 'Barre', 'Abdisalam', 'Fuad'];
const FEMALE = ['Hodan', 'Fadumo', 'Ayaan', 'Amina', 'Hawo', 'Sagal', 'Khadija', 'Ifrah', 'Maryan', 'Nimco', 'Sahra', 'Deqa', 'Ubah', 'Ilhan', 'Zamzam', 'Asha', 'Halima', 'Rahma', 'Naima', 'Safiya', 'Hibo', 'Muna', 'Saynab', 'Anab', 'Iman', 'Luul', 'Nasra', 'Shukri', 'Farhiya', 'Habiba', 'Bilan', 'Dahabo'];
const FAMILY = ['Abdi', 'Ali', 'Hassan', 'Mohamud', 'Ahmed', 'Warsame', 'Farah', 'Osman', 'Jama', 'Yusuf', 'Ismail', 'Omar', 'Duale', 'Nur', 'Aden', 'Hirsi', 'Guled', 'Egal', 'Haji', 'Samatar', 'Hersi', 'Barre', 'Elmi', 'Isse', 'Mire', 'Kahin', 'Galaal', 'Roble', 'Dirir', 'Shire'];
const STREETS = ['Maka Al-Mukarama Road', 'Afgooye Road', 'Wadnaha Street', 'Jidka Warshadaha', 'Hodan Main Road', 'Bakaaro Lane', 'Zoobe Junction Street', 'Km4 Avenue', 'Sinay Road', 'Taleex Street'];

function makeNamer(rng) {
  const used = new Set();
  const unique = (build) => {
    for (let i = 0; i < 200; i += 1) { const n = build(); if (!used.has(n)) { used.add(n); return n; } }
    const n = `${build()} ${used.size}`;
    used.add(n);
    return n;
  };
  const person = (sex) => unique(() => `${rng.pick(sex === 'Female' ? FEMALE : MALE)} ${rng.pick(MALE)} ${rng.pick(FAMILY)}`);
  const mother = () => `${rng.pick(FEMALE)} ${rng.pick(MALE)} ${rng.pick(FAMILY)}`;
  const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');
  return { person, mother, slug, street: () => `${rng.int(1, 120)} ${rng.pick(STREETS)}` };
}

module.exports = { makeNamer, MALE, FEMALE, FAMILY };
