// Rivalries that have no trophy in the game. The ones that do are in
// trophies.js (category 'rivalry'), with their artwork and Trophy Room slot.
// Together they are the app's built-in rivalries: read them through
// getBuiltInRivalries (utils/trophyEngine.js), which applies a dynasty's edits.
//
// Keep each `id` stable. A dynasty's edits (rivalryOverrides) are keyed by it.
// `trophyName` is a real-life trophy the game doesn't include.
//
// Group of 5 / independent pairings: Wikipedia, "List of NCAA college football
// rivalry games" (Dec 2026).
export const NAMED_RIVALRIES = [
  // ── Group of 5, Pac-12 and independents ──────────────────────────────────
  { id: 'rivalry-app-ccu', name: 'Appalachian State–Coastal Carolina Rivalry', teamTids: [3, 19] }, // Appalachian State Mountaineers / Coastal Carolina Chanticleers
  { id: 'rivalry-app-gaso', name: 'Deeper Than Hate', teamTids: [3, 35] }, // Appalachian State Mountaineers / Georgia Southern Eagles
  { id: 'rivalry-app-mrsh', name: 'The Old Mountain Feud', teamTids: [3, 61] }, // Appalachian State Mountaineers / Marshall Thundering Herd
  { id: 'rivalry-ariz-unm', name: 'Arizona–New Mexico Rivalry', teamTids: [4, 115] }, // Arizona Wildcats / New Mexico Lobos
  { id: 'rivalry-army-navy', name: 'Army–Navy Game', teamTids: [6, 66] }, // Army Black Knights / Navy Midshipmen
  { id: 'rivalry-army-nd', name: 'Army–Notre Dame Rivalry', teamTids: [6, 68] }, // Army Black Knights / Notre Dame Fighting Irish
  { id: 'rivalry-arst-mem', name: 'Paint Bucket Bowl', teamTids: [7, 55] }, // Arkansas State Red Wolves / Memphis Tigers
  { id: 'rivalry-aub-tuln', name: 'Auburn–Tulane Rivalry', teamTids: [9, 101] }, // Auburn Tigers / Tulane Green Wave
  { id: 'rivalry-bc-mass', name: 'Boston College–UMass Rivalry', teamTids: [12, 54] }, // Boston College Eagles / Massachusetts Minutemen
  { id: 'rivalry-bgsu-kent', name: 'Bowling Green–Kent State Rivalry', teamTids: [13, 46], trophyName: 'Anniversary Award' }, // Bowling Green Falcons / Kent State Golden Flashes
  { id: 'rivalry-bois-nev', name: 'Boise State–Nevada Rivalry', teamTids: [14, 70] }, // Boise State Broncos / Nevada Wolf Pack
  { id: 'rivalry-bu-rice', name: 'Baylor–Rice Rivalry', teamTids: [15, 84] }, // Baylor Bears / Rice Owls
  { id: 'rivalry-ccu-lib', name: 'Coastal Carolina–Liberty Rivalry', teamTids: [19, 49] }, // Coastal Carolina Chanticleers / Liberty Flames
  { id: 'rivalry-conn-mass', name: 'UConn–UMass Rivalry', teamTids: [24, 54], trophyName: 'Southwick Jug' }, // Connecticut Huskies / Massachusetts Minutemen
  { id: 'rivalry-conn-syr', name: 'Syracuse–UConn Rivalry', teamTids: [24, 92] }, // Connecticut Huskies / Syracuse Orange
  { id: 'rivalry-ecu-mrsh', name: 'East Carolina–Marshall Rivalry', teamTids: [28, 61] }, // East Carolina Pirates / Marshall Thundering Herd
  { id: 'rivalry-ecu-ncst', name: 'East Carolina–NC State Rivalry', teamTids: [28, 67], trophyName: 'Victory Barrel' }, // East Carolina Pirates / North Carolina State Wolfpack
  { id: 'rivalry-fres-haw', name: 'Fresno State–Hawaii Rivalry', teamTids: [33, 38], trophyName: 'Golden Screwdriver' }, // Fresno State Bulldogs / Hawaii Rainbow Warriors
  { id: 'rivalry-gaso-gsu', name: 'Georgia Grown Bowl', teamTids: [35, 36] }, // Georgia Southern Eagles / Georgia State Panthers
  { id: 'rivalry-jkst-troy', name: 'Battle for the Ol’ School Bell', teamTids: [43, 99], trophyName: 'Ol’ School Bell' }, // Jacksonville State Gamecocks / Troy Trojans
  { id: 'rivalry-jmu-lib', name: 'Battle of the Blue Ridge', teamTids: [44, 49] }, // James Madison Dukes / Liberty Flames
  { id: 'rivalry-jmu-odu', name: 'Royal Rivalry', teamTids: [44, 74], trophyName: 'Royal Rivalry Trophy' }, // James Madison Dukes / Old Dominion Monarchs
  { id: 'rivalry-lou-mem', name: 'Louisville–Memphis Rivalry', teamTids: [50, 55] }, // Louisville Cardinals / Memphis Tigers
  { id: 'rivalry-lt-ul', name: 'Louisiana–Louisiana Tech Rivalry', teamTids: [52, 110] }, // Louisiana Tech Bulldogs / Louisiana Ragin' Cajuns
  { id: 'rivalry-lt-ulm', name: 'Louisiana Tech–UL Monroe Rivalry', teamTids: [52, 111] }, // Louisiana Tech Bulldogs / UL Monroe Warhawks
  { id: 'rivalry-lt-usm', name: 'Rivalry in Dixie', teamTids: [52, 120] }, // Louisiana Tech Bulldogs / Southern Mississippi Golden Eagles
  { id: 'rivalry-m-oh-ohio', name: 'Battle of the Bricks', teamTids: [53, 75] }, // Miami Redhawks / Ohio Bobcats
  { id: 'rivalry-mem-miss', name: 'Mid-South Rivalry', teamTids: [55, 59] }, // Memphis Tigers / Ole Miss Rebels
  { id: 'rivalry-mem-uc', name: 'Cincinnati–Memphis Rivalry', teamTids: [55, 104] }, // Memphis Tigers / Cincinnati Bearcats
  { id: 'rivalry-mem-usm', name: 'Black and Blue Bowl', teamTids: [55, 120] }, // Memphis Tigers / Southern Mississippi Golden Eagles
  { id: 'rivalry-miss-tuln', name: 'Ole Miss–Tulane Rivalry', teamTids: [59, 101] }, // Ole Miss Rebels / Tulane Green Wave
  { id: 'rivalry-mrsh-wvu', name: 'Friends of Coal Bowl', teamTids: [61, 135] }, // Marshall Thundering Herd / West Virginia Mountaineers
  { id: 'rivalry-mtsu-wku', name: '100 Miles of Hate', teamTids: [64, 132] }, // Middle Tennessee State Blue Raiders / Western Kentucky Hilltoppers
  { id: 'rivalry-navy-nd', name: 'Notre Dame–Navy Rivalry', teamTids: [66, 68], trophyName: 'Rip Miller Trophy' }, // Navy Midshipmen / Notre Dame Fighting Irish
  { id: 'rivalry-ndsu-wyo', name: 'Battle of the Basins', teamTids: [142, 136], trophyName: 'Drill Bit' }, // North Dakota State Bison / Wyoming Cowboys
  { id: 'rivalry-nmsu-unm', name: 'Rio Grande Rivalry', teamTids: [72, 115], trophyName: 'The Roaster' }, // New Mexico State Aggies / New Mexico Lobos
  { id: 'rivalry-okst-tlsa', name: 'Oklahoma State–Tulsa Rivalry', teamTids: [76, 97] }, // Oklahoma State Cowboys / Tulsa Golden Hurricane
  { id: 'rivalry-ore-orst', name: 'Civil War', teamTids: [77, 78], trophyName: 'Platypus Trophy' }, // Oregon Ducks / Oregon State Beavers
  { id: 'rivalry-orst-wsu', name: 'Oregon State–Washington State Rivalry', teamTids: [78, 134], trophyName: 'No Name Trophy' }, // Oregon State Beavers / Washington State Cougars
  { id: 'rivalry-rice-smu', name: 'Rice–SMU Rivalry', teamTids: [84, 90], trophyName: 'Mayor’s Cup' }, // Rice Owls / SMU Mustangs
  { id: 'rivalry-rice-tex', name: 'Rice–Texas Rivalry', teamTids: [84, 96] }, // Rice Owls / Texas Longhorns
  { id: 'rivalry-shsu-txst', name: 'Sam Houston–Texas State Rivalry', teamTids: [88, 102] }, // Sam Houston State Bearkats / Texas State Bobcats
  { id: 'rivalry-sjsu-stan', name: 'Bill Walsh Legacy Game', teamTids: [89, 91] }, // San Jose State Spartans / Stanford Cardinal
  { id: 'rivalry-smu-unt', name: 'Safeway Bowl', teamTids: [90, 116] }, // SMU Mustangs / North Texas Mean Green
  { id: 'rivalry-txst-utsa', name: 'I-35 Rivalry', teamTids: [102, 125] }, // Texas State Bobcats / UTSA Roadrunners
  { id: 'rivalry-ul-ulm', name: 'Battle on the Bayou', teamTids: [110, 111], trophyName: 'Wooden Boot' }, // Louisiana Ragin' Cajuns / UL Monroe Warhawks

  // ── Power conferences ─────────────────────────────────────────────────────
  { id: 'rivalry-aub-bama', name: 'Iron Bowl', teamTids: [9, 11] }, // Auburn Tigers / Alabama Crimson Tide
  { id: 'rivalry-bama-lsu', name: 'LSU–Alabama Rivalry', teamTids: [11, 51] }, // Alabama Crimson Tide / LSU Tigers
  { id: 'rivalry-bama-ut', name: 'Third Saturday in October', teamTids: [11, 122] }, // Alabama Crimson Tide / Tennessee Volunteers
  { id: 'rivalry-byu-utah', name: 'Holy War', teamTids: [17, 123] }, // Brigham Young Cougars / Utah Utes
  { id: 'rivalry-fla-fsu', name: 'Florida–Florida State Rivalry', teamTids: [32, 34] }, // Florida Gators / Florida State Seminoles
  { id: 'rivalry-fla-mia', name: 'Florida–Miami Rivalry', teamTids: [32, 56] }, // Florida Gators / Miami Hurricanes
  { id: 'rivalry-fla-uga', name: 'World’s Largest Outdoor Cocktail Party', teamTids: [32, 107] }, // Florida Gators / Georgia Bulldogs
  { id: 'rivalry-fsu-mia', name: 'Florida State–Miami Rivalry', teamTids: [34, 56] }, // Florida State Seminoles / Miami Hurricanes
  { id: 'rivalry-mich-osu', name: 'The Game', teamTids: [57, 79] }, // Michigan Wolverines / Ohio State Buckeyes
  { id: 'rivalry-ncst-unc', name: 'Tobacco Road Rivalry', teamTids: [67, 113] }, // North Carolina State Wolfpack / North Carolina Tar Heels
  { id: 'rivalry-ncst-wake', name: 'NC State–Wake Forest Rivalry', teamTids: [67, 129] }, // North Carolina State Wolfpack / Wake Forest Demon Deacons
  { id: 'rivalry-okst-ou', name: 'Bedlam', teamTids: [76, 80] }, // Oklahoma State Cowboys / Oklahoma Sooners
  { id: 'rivalry-osu-psu', name: 'Ohio State–Penn State Rivalry', teamTids: [79, 82] }, // Ohio State Buckeyes / Penn State Nittany Lions
  { id: 'rivalry-tamu-tex', name: 'Lone Star Showdown', teamTids: [93, 96] }, // Texas A&M Aggies / Texas Longhorns
  { id: 'rivalry-uk-ut', name: 'Kentucky–Tennessee Rivalry', teamTids: [109, 122] }, // Kentucky Wildcats / Tennessee Volunteers
  { id: 'rivalry-ut-van', name: 'Tennessee–Vanderbilt Rivalry', teamTids: [122, 127] }, // Tennessee Volunteers / Vanderbilt Commodores
]
