// Word packs. Each pair is "Word A|Word B" — two things that are close but not the same.
// A leading "~" marks a pair that uses Hindi/Marathi words (left out when the room picks "English only").
// To add your own pack, copy one block below and give it a new id.

export const PACKS = [
  {
    id: 'khana', name: 'Desi khana', emoji: '🍛',
    pairs: [
      'Vada Pav|Dabeli', 'Pav Bhaji|Misal Pav', 'Samosa|Kachori', 'Biryani|Pulao',
      'Dosa|Uttapam', 'Idli|Dhokla', 'Gulab Jamun|Rasgulla', 'Jalebi|Imarti',
      'Chai|Coffee', '~Lassi|Chaas', 'Poha|Upma', 'Pani Puri|Bhel Puri',
      'Momos|Spring Rolls', 'Kulfi|Ice Cream', 'Paratha|Naan', 'Chole Bhature|Puri Bhaji',
      'Shrikhand|Basundi', 'Modak|Puran Poli', 'Butter Chicken|Paneer Butter Masala', 'Thali|Buffet',
      'Rajma Chawal|Dal Chawal', 'Kanda Bhaji|Pakoda', 'Tandoori Chicken|Chicken Tikka', 'Masala Dosa|Medu Vada',
      'Kheer|Halwa', '~Nimbu Pani|Jaljeera', 'Rabdi|Rasmalai', 'Chilli Chicken|Chicken 65',
      'Hakka Noodles|Fried Rice', 'Bun Maska|Toast', 'Sugarcane Juice|Coconut Water', 'Sabudana Khichdi|Sabudana Vada'
    ]
  },
  {
    id: 'filmy', name: 'Bollywood & TV', emoji: '🎬',
    pairs: [
      'Shah Rukh Khan|Salman Khan', 'Amitabh Bachchan|Rajinikanth', '3 Idiots|Munna Bhai MBBS', 'Sholay|Deewaar',
      'Dilwale Dulhania Le Jayenge|Kuch Kuch Hota Hai', 'Hera Pheri|Welcome', 'Lagaan|Chak De India', 'Dhoom|Race',
      'Kaun Banega Crorepati|Bigg Boss', 'Taarak Mehta Ka Ooltah Chashmah|The Kapil Sharma Show', 'Baahubali|KGF', 'Pushpa|RRR',
      'Sacred Games|Mirzapur', 'Panchayat|Gullak', 'Deepika Padukone|Alia Bhatt', 'Ranbir Kapoor|Ranveer Singh',
      'Akshay Kumar|Ajay Devgn', 'Arijit Singh|Atif Aslam', 'A. R. Rahman|Pritam', 'Interval|Climax',
      'Multiplex|Single Screen', 'Popcorn|Nachos', 'Zindagi Na Milegi Dobara|Dil Chahta Hai', 'Golmaal|Housefull',
      'Andhadhun|Drishyam', 'Shaktimaan|Krrish', 'Mogambo|Gabbar Singh', 'Item Song|Wedding Song',
      'Villain|Sidekick', 'Doordarshan|Cartoon Network'
    ]
  },
  {
    id: 'cricket', name: 'Cricket & sports', emoji: '🏏',
    pairs: [
      'Sachin Tendulkar|Virat Kohli', 'MS Dhoni|Rohit Sharma', 'Six|Four', 'IPL|World Cup',
      'Yorker|Bouncer', 'Gully Cricket|Box Cricket', 'Run Out|Stumped', 'Umpire|Match Referee',
      'Test Match|T20', 'Wicketkeeper|Slip Fielder', 'Kabaddi|Kho-Kho', 'Badminton|Tennis',
      'Chennai Super Kings|Mumbai Indians', 'Hat-trick|Century', 'Duck|Maiden Over', 'Free Hit|No Ball',
      'Super Over|Rain Delay', 'Commentator|Cheerleader', 'Jasprit Bumrah|Mohammed Shami', 'Neeraj Chopra|P. V. Sindhu',
      'Football|Hockey', 'Marathon|Cyclothon', 'Gym|Yoga', 'Chess|Carrom',
      'Tennis Ball|Plastic Ball', 'Toss|Timeout', 'Stadium|Turf'
    ]
  },
  {
    id: 'maha', name: 'Pune & Maharashtra', emoji: '🏰',
    pairs: [
      'Shaniwar Wada|Lal Mahal', 'Sinhagad|Rajgad', 'FC Road|JM Road', 'Lonavala|Mahabaleshwar',
      'Ganpati|Navratri', 'Ajanta|Ellora', 'Bibi Ka Maqbara|Taj Mahal', 'Dhol Tasha|DJ',
      '~Puneri Pati|Notice Board', 'Local Train|Metro', 'Auto Rickshaw|PMPML Bus', 'Hinjewadi|Kharadi',
      'Marine Drive|Juhu Beach', '~Kolhapuri Chappal|Mojari', 'Misal|Usal', '~Wada|Chawl',
      'Alibaug|Kashid', 'Pune|Mumbai', 'Nashik|Nagpur', 'Mastani|Thick Shake',
      'Shrewsbury Biscuits|Bakarwadi', 'Konkan|Goa', 'Gudi Padwa|Makar Sankranti', 'Lavani|Garba',
      'Lalbaugcha Raja|Dagdusheth Ganpati', 'Mahabaleshwar Strawberry|Nashik Grapes', 'Rajmachi|Harishchandragad',
      'Paragliding|River Rafting', 'Punekar|Mumbaikar', 'Daulatabad Fort|Raigad Fort'
    ]
  },
  {
    id: 'office', name: 'Office life', emoji: '💼',
    pairs: [
      'Appraisal|Promotion', 'Daily Standup|Status Call', 'Hike|Bonus', 'Notice Period|Probation',
      'Work From Home|Hybrid', 'Excel|PowerPoint', 'Deadline|Escalation', 'Manager|Team Lead',
      'Sick Leave|Comp Off', 'Teams|Zoom', 'LinkedIn|Naukri', 'HR|Admin',
      'Onsite|Client Visit', 'Office Cab|Shuttle Bus', 'Cafeteria|Pantry', 'Timesheet|Attendance',
      'Town Hall|Offsite', 'Resignation|Layoff', 'Intern|Fresher', 'Weekend|Public Holiday',
      'Reply All|CC', 'Mute|Camera Off', 'Hot Desk|Cubicle', 'Out of Office|Do Not Disturb',
      'Salary Slip|Offer Letter', 'KT Session|Training', 'Go-Live|Hypercare', 'Jira Ticket|Bug Report',
      'Coffee Machine|Water Cooler', 'Team Lunch|Team Outing'
    ]
  },
  {
    id: 'desi', name: 'Desi life', emoji: '🪔',
    pairs: [
      'Pressure Cooker|Mixer Grinder', '~Shaadi|Sagai', 'Mehendi|Haldi', 'Baraat|Sangeet',
      '~Rangoli|Toran', 'Diwali|Holi', 'Raksha Bandhan|Bhai Dooj', '~Kirana Store|Supermarket',
      '~Jugaad|Shortcut', '~Chappal|Sandal', 'Dupatta|Stole', 'Saree|Lehenga',
      'Kurta|Sherwani', 'Tiffin|Lunch Box', 'Bucket Bath|Shower', '~Sharmaji ka Beta|Topper',
      '~Nani|Dadi', 'Sleeper Class|AC 3-Tier', 'Petrol Pump|CNG Station', 'Antakshari|Dumb Charades',
      'Carrom|Ludo', 'Rakhi|Friendship Band', '~Agarbatti|Dhoop', 'Diya|Candle',
      'Cooler|AC', 'Inverter|Generator', '~Chai Tapri|Cafe', '~Matka|Water Filter',
      'Housing Society|Chawl', 'Mosquito Coil|Mosquito Net', 'Dhaba|Restaurant', '~Shagun Envelope|Gift Card'
    ]
  },
  {
    id: 'brands', name: 'Apps & brands', emoji: '📱',
    pairs: [
      'Swiggy|Zomato', 'Amazon|Flipkart', 'Paytm|Google Pay', 'Netflix|Hotstar',
      'Ola|Uber', 'Instagram|Snapchat', 'WhatsApp|Telegram', 'YouTube|Instagram Reels',
      'Parle-G|Marie Gold', 'Amul|Mother Dairy', 'Thums Up|Coca-Cola', 'Frooti|Maaza',
      'Dairy Milk|5 Star', 'Maggi|Yippee', 'Royal Enfield|Jawa', 'Activa|Pulsar',
      'Maruti 800|Nano', 'Blinkit|Zepto', 'Jio|Airtel', 'Nokia|BlackBerry',
      'iPhone|OnePlus', 'Spotify|JioSaavn', "Haldiram's|Bikaji", 'Myntra|Ajio',
      'BookMyShow|PVR', 'IRCTC|RedBus', "Domino's|Pizza Hut", "McDonald's|Burger King",
      'Starbucks|Café Coffee Day', 'Lays|Kurkure', 'Bournvita|Horlicks', 'Fevicol|Fevikwik'
    ]
  },
  {
    id: 'everyday', name: 'Everyday things', emoji: '🌍',
    pairs: [
      'Beach|Swimming Pool', 'Doctor|Nurse', 'Teacher|Professor', 'Cat|Dog',
      'Lion|Tiger', 'Guitar|Violin', 'Pizza|Burger', 'Sun|Moon',
      'Laptop|Tablet', 'Bicycle|Scooter', 'Pen|Pencil', 'Rain|Snow',
      'Mountain|Volcano', 'Pillow|Blanket', 'Toothbrush|Comb', 'Ring|Bracelet',
      'Umbrella|Raincoat', 'Hotel|Hostel', 'Airport|Railway Station', 'Birthday|Anniversary',
      'Ghost|Zombie', 'Library|Bookstore', 'Hospital|Pharmacy', 'Lift|Escalator',
      'Soap|Shampoo', 'Fridge|Microwave', 'Spoon|Fork', 'Mirror|Window',
      'Watch|Clock', 'Train|Bus', 'Butterfly|Moth', 'Crow|Pigeon',
      'Selfie|Group Photo', 'Tattoo|Piercing', 'Painting|Photograph', 'Dream|Nightmare',
      'Circus|Zoo', 'Pirate|Ninja'
    ]
  },
  {
    id: 'bol', name: 'Hinglish words', emoji: '🗣️',
    pairs: [
      '~Jugaad|Setting', '~Bakwaas|Gupshup', '~Dost|Bhai', '~Jhakaas|Bindaas',
      '~Jhagda|Lafda', '~Mast|Zabardast', '~Nautanki|Drama', '~Thali|Katori',
      '~Chulha|Gas Stove', '~Kursi|Palang', '~Almari|Sandook', '~Takiya|Rajai',
      '~Balti|Lota', '~Chhata|Topi', '~Chashma|Ghadi', '~Kanghi|Shisha',
      '~Patang|Lattu', '~Gilli Danda|Kanche', '~Chhupan Chhupai|Pakda Pakdi', '~Mela|Haat',
      '~Saas|Nanad', '~Jija|Devar', '~Mama|Chacha', '~Pyaaz|Lehsun',
      '~Mirchi|Adrak', '~Ghee|Makkhan', '~Bhoot|Chudail', '~Raja|Nawab',
      '~Sasural|Maika', '~Kanjoos|Udhaar'
    ]
  }
];

// Turn the compact strings into usable pairs.
export function packPairs(pack) {
  return pack.pairs.map((raw, i) => {
    const hinglish = raw.startsWith('~');
    const [a, b] = (hinglish ? raw.slice(1) : raw).split('|').map(s => s.trim());
    return { id: `${pack.id}-${i}`, a, b, hinglish };
  });
}

// Host's own pairs, one per line: "Word, Other word" (comma, slash, | or " vs " all work).
export function parseCustom(text) {
  if (!text) return [];
  const out = [];
  text.split('\n').forEach((line, i) => {
    const parts = line.split(/\s*(?:,|\||\/|\s+vs\.?\s+)\s*/i).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2 && parts[0].toLowerCase() !== parts[1].toLowerCase()) {
      out.push({ id: `c-${hash(parts[0] + '|' + parts[1])}`, a: parts[0], b: parts[1], hinglish: false, custom: true });
    }
  });
  return out;
}

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
