// Seeded pipeline output for the three visits (steps 5 to 7 of the brief).
// Facts follow the ground truth in the build prompt, checked against the transcripts.
// Evidence quotes are resolved from the real transcript files at runtime (by timeSeconds).

const tr = (t, cert = 'stated', note) => ({ kind: 'transcript', t, cert, note })
const ph = (photoId, observation, issues = []) => ({ kind: 'photo', photoId, observation, issues })

const ALL_VISITS = [
  {
    id: 'v1',
    n: 1,
    site: 'Former three-flat house, now single-family',
    title: 'Heat pump and PV',
    date: '2026-11-18',
    consultant: 'Speaker 1',
    transcript: 'transcript-1.json',
    scope: 'Heat pump, PV, battery',
    notes:
      'Customer wants PV with battery plus a heat pump. Group installation pricing offered on the heat pump. Consultant planned the neighbour\'s roof by mistake at 18:51 and corrected it. Antenna and skylight sit in the middle of the roof and must be planned around.',
    keyQuotes: [
      { t: 804, label: 'Cost: new meter cabinet' },
      { t: 984, label: 'Scaffolding along the eaves, both sides' },
      { t: 1152, label: 'Garage roof and dormer faces left out' },
      { t: 1455, label: 'Cabinet, tank and PV pricing' },
      { t: 1723, label: 'Power of attorney sent with the offer' },
    ],
    fields: [
      {
        k: 'tile', group: 'roof', label: 'Tile type', value: 'Frankfurt pan tile', status: 'filled', blocking: true,
        source: 'Consultant corrected the homeowner',
        reasons: ['Consultant statement beats the homeowner guess', 'Roof photo shows concrete pan tiles'],
        ev: [tr(1169, 'hedged'), tr(1174, 'stated'), ph('p28', 'Concrete pan tiles on both faces')],
        history: [{ by: 'ai', old: 'Beaver tail (homeowner)', new: 'Frankfurt pan tile', reason: 'Consultant correction at 19:34' }],
      },
      {
        k: 'pitch', group: 'roof', label: 'Roof pitch', value: '28°', status: 'filled', blocking: true,
        source: 'Drone measurement',
        reasons: ['Measured value beats the earlier estimate of about 25°', 'Later correction wins'],
        ev: [tr(1158, 'hedged', 'Earlier estimate'), tr(1164, 'stated')],
        history: [{ by: 'ai', old: '25° (estimate)', new: '28° (drone)', reason: 'Measured value is later and ranks higher' }],
      },
      {
        k: 'tilephoto', group: 'roof', label: 'Photo of a roof tile', value: null, status: 'missing', blocking: false,
        source: 'No close-up in the set',
        reasons: ['Only far-away roof photos exist. A pattern from a distance does not qualify.'],
        ev: [tr(1189, 'stated', 'Spare tiles are in the garage')],
        flags: [{ code: 'MISSING_PHOTO', sev: 'medium', msg: 'No tile close-up for this visit.', action: 'Ask the consultant for a tile close-up. Spare tiles are in the garage.' }],
      },
      {
        k: 'cover', group: 'roof', label: 'Roof surfaces to cover', value: '2 photos (east and west)', status: 'filled', blocking: false, photoSlot: 'cover',
        source: 'Consultant photos',
        reasons: ['Consultant took pictures of both sides and said which to leave out'],
        ev: [tr(1152, 'stated'), ph('p28', 'East-west roof'), ph('p09', 'Roof with dormers and skylights')],
      },
      {
        k: 'nocover', group: 'roof', label: 'Roof surfaces not to cover', value: 'Garage roof, dormer faces', status: 'needs_check', blocking: false, photoSlot: 'nocover',
        source: 'Consultant said so, no dormer photo',
        reasons: ['Garage roof photo is present', 'No dedicated photo of the dormer faces'],
        ev: [tr(1152, 'stated'), ph('p24', 'Corrugated outbuilding roof')],
        flags: [
          { code: 'MISSING_PHOTO', sev: 'medium', msg: 'No photo of the dormer faces that are left out.', action: 'Ask for one photo per excluded surface.' },
          { code: 'POSSIBLE_ASBESTOS', sev: 'high', msg: 'Corrugated roofing on the outbuilding looks like fibre cement. Possible asbestos, verify on site.', action: 'Plan a check before any work on or near that roof.', photo: 'p24' },
        ],
      },
      {
        k: 'heritage', group: 'building', label: 'Building listed (heritage)', value: null, status: 'missing', blocking: false,
        source: 'Not discussed', reasons: ['Nobody mentioned heritage protection.'], ev: [],
        flags: [{ code: 'LOW_CONFIDENCE', sev: 'medium', msg: 'Heritage status was not asked.', action: 'Ask the consultant or look it up with the building office.' }],
      },
      {
        k: 'ownership', group: 'building', label: 'Ownership', value: null, status: 'missing', blocking: false,
        source: 'Not discussed', reasons: ['"When we bought it" suggests ownership but it was never stated as a category.'], ev: [tr(716, 'hearsay')],
      },
      {
        k: 'scaffold', group: 'building', label: 'Scaffolding can be put up', value: 'Yes, 150 cm between wall and hedge', status: 'filled', blocking: false,
        source: 'Consultant measurement',
        reasons: ['Access width stated: 150 cm between wall and hedge'],
        ev: [tr(984, 'stated'), tr(992, 'stated'), ph('p34', 'Path along the eaves side')],
      },
      {
        k: 'scaffoldphoto', group: 'building', label: 'Scaffolding area photos', value: '3 photos', status: 'needs_check', blocking: false, photoSlot: 'scaffold',
        source: 'Consultant photos',
        reasons: ['Two sides need scaffolding. One narrow passage is not clearly measured.'],
        ev: [tr(992, 'stated'), ph('p15', 'Hedge side'), ph('p34', 'Pavement strip'), ph('p33', 'Narrow passage with bin')],
        flags: [{ code: 'LOW_CONFIDENCE', sev: 'medium', msg: 'Narrow passage with a bin. Clearance not measured.', action: 'Ask for the passage width on the bin side.', photo: 'p33' }],
      },
      {
        k: 'cabphoto', group: 'cabinet', label: 'Open meter cabinet photos', value: '2 photos', status: 'filled', blocking: true, photoSlot: 'cabinet',
        source: 'Consultant photos',
        reasons: ['Cabinet is open in both photos'],
        ev: [ph('p23', 'Porcelain fuses, disc meter'), ph('p25', 'Two meters side by side')],
      },
      {
        k: 'replace', group: 'cabinet', label: 'Meter cabinet replacement', value: 'Yes', status: 'filled', blocking: true,
        source: 'Consultant confirmed, photo agrees',
        reasons: ['Consultant stated it, photos show porcelain fuses and no space for the PV'],
        ev: [tr(792, 'stated'), tr(804, 'stated', '3,500 EUR'), ph('p23', 'Porcelain fuses, disc meter')],
        flags: [{ code: 'OUTDATED_CABINET', sev: 'high', msg: 'Old cabinet with porcelain fuses and no room for PV. Cost driver of 3,500 EUR.', action: 'Include the cabinet in the offer.', photo: 'p23' }],
      },
      {
        k: 'cabnum', group: 'cabinet', label: 'Meter cabinet number', value: null, status: 'missing', blocking: true,
        source: 'Not visible, not stated',
        reasons: ['No label with a cabinet number in the photos', 'The meter number is a different thing and must not be copied here'],
        ev: [],
        flags: [{ code: 'MISSING_PHOTO', sev: 'blocker', msg: 'No cabinet number. The meter number is not a substitute.', action: 'Ask the consultant for a photo of the label on the cabinet.' }],
      },
      {
        k: 'meternum', group: 'meter', label: 'Meter number', value: '1ESY 1161 204937 (main), 1EMH 0015 882306 (attic)', status: 'filled', blocking: true, mask: true,
        source: 'Spoken by the consultant, display photo unreadable',
        reasons: ['Number was read out clearly. No photo OCR to compare, because the display is blown out.'],
        ev: [tr(756, 'stated'), tr(780, 'stated')],
      },
      {
        k: 'm180', group: 'meter', label: 'Reading 1.8.0 (main meter)', value: '37906 kWh (spoken)', status: 'needs_check', blocking: false,
        source: 'Spoken, photo unreadable',
        reasons: ['Display photo is blown out by reflection. Spoken value cannot be compared with OCR.'],
        ev: [tr(762, 'stated'), ph('p18', 'Overexposed display', ['Glare / reflection', 'Display unreadable'])],
        flags: [{ code: 'POOR_PHOTO_QUALITY', sev: 'high', msg: 'Meter display photo has glare, the reading cannot be confirmed.', action: 'Retake 1.8.0 from the side without reflection.', photo: 'p18' }],
      },
      {
        k: 'm280', group: 'meter', label: 'Reading 2.8.0', value: 'Not applicable: nothing fed in', status: 'not_applicable', blocking: false,
        source: 'No PV on the roof yet', reasons: ['Homeowner confirmed no PV at the house'], ev: [tr(1322, 'stated'), tr(1326, 'stated')],
      },
      {
        k: 'meters', group: 'meter', label: 'Active meters', value: '2 (main and attic)', status: 'conflict', blocking: true,
        source: 'Photo and consultant vs homeowner',
        reasons: ['Homeowner said one meter. Photos show two. Homeowner then remembered the attic meter.'],
        ev: [tr(732, 'stated', 'Homeowner: just the one'), tr(737, 'stated'), ph('p25', 'Two meters in one cabinet')],
        conflict: {
          valueA: 'One active meter', sideA: [tr(732, 'stated')],
          valueB: 'Two active meters', sideB: [ph('p25', 'Disc meter and digital meter side by side'), tr(737, 'stated')],
          hint: 'Homeowner corrected himself afterwards. Photo and consultant agree on two. Confirm once, then merge.',
        },
        flags: [{ code: 'EXTRA_METER', sev: 'high', msg: 'Second meter for the attic flat, homeowner first said "just one".', action: 'Confirm both meters, plan the merge.', photo: 'p25' }],
      },
      {
        k: 'merge', group: 'meter', label: 'Meters need merging', value: 'Yes (probable, unconfirmed)', status: 'needs_check', blocking: false,
        source: 'Consultant intent', reasons: ['Consultant said "we\'d merge those", the grid operator has not confirmed.'], ev: [tr(747, 'stated')],
      },
      {
        k: 'change', group: 'meter', label: 'Meter change needed', value: 'Yes', status: 'filled', blocking: false,
        source: 'Consultant', reasons: ['Grid operator swaps to a two-way meter once PV is on'], ev: [tr(804, 'stated')],
      },
      {
        k: 'm14a', group: 'pv', label: '§14a option', value: 'Module 1, no separate meter', status: 'filled', blocking: false,
        source: 'Homeowner decided', reasons: ['Customer chose Module 1, consultant noted it'], ev: [tr(846, 'stated'), tr(849, 'stated'), tr(853, 'stated')],
      },
      {
        k: 'control', group: 'pv', label: 'Control box', value: null, status: 'missing', blocking: false,
        source: 'Not stated', reasons: ['Connection type (EEBUS or relay) never came up.'], ev: [],
      },
      {
        k: 'pv', group: 'pv', label: 'Existing PV', value: 'No (the company has PV, not this house)', status: 'filled', blocking: false,
        source: 'Homeowner stated', reasons: ['Homeowner confirmed nothing on this roof'], ev: [tr(1322, 'stated'), tr(1326, 'stated')],
      },
      {
        k: 'servicebox', group: 'meter', label: 'Service connection box and main fuse', value: 'Photo present, rating not visible', status: 'needs_check', blocking: false, photoSlot: 'box',
        source: 'Consultant photo', reasons: ['Grey box was photographed closed'],
        ev: [tr(820, 'stated'), ph('p16', 'Closed grey box', ['Fuse rating not visible'])],
        flags: [{ code: 'FUSE_NOT_VISIBLE', sev: 'medium', msg: 'Main fuse rating is not visible. A heat pump plus wallbox needs it.', action: 'Ask for a photo with the cover open.', photo: 'p16' }],
      },
      {
        k: 'poa', group: 'pv', label: 'Power of attorney', value: 'Will be sent with the offer', status: 'deferred', blocking: false,
        source: 'Consultant', reasons: ['Not produced at the visit'], ev: [tr(1723, 'deferred')],
      },
    ],
    extraFlags: [
      { code: 'WRONG_BUILDING', sev: 'info', msg: 'Consultant first planned on the neighbour\'s roof and then corrected it. Check that all roof photos show this house.', action: 'Verify roof photos against the street view.', evidence: [tr(1131, 'stated')] },
      { code: 'EXISTING_PV', sev: 'info', msg: 'Antenna and skylight sit in the middle of the roof. Plan the modules around them.', action: 'Note the obstacles in the layout.', evidence: [tr(1109, 'stated')] },
    ],
  },

  {
    id: 'v2',
    n: 2,
    site: 'Familie Muster',
    title: 'PV, battery and heat pump',
    date: '2026-11-19',
    consultant: 'Speaker 1',
    transcript: 'transcript-2.json',
    scope: 'PV, battery, heat pump, wallbox',
    notes:
      'Dormers were forced by the building office. Wind exposure on site. Customer already has a balcony micro-PV of 2 x 400 W. Needs two weeks to clear the cellar. Backup power and wallbox included in the offer.',
    keyQuotes: [
      { t: 339, label: 'Wind: panels have come off before' },
      { t: 1466, label: '18 kWp possible with the solar thermal removed' },
      { t: 1546, label: 'Do not add modules without telling us' },
      { t: 1642, label: 'Total about 17,640 EUR' },
      { t: 1719, label: 'Power of attorney in the email' },
    ],
    fields: [
      {
        k: 'tile', group: 'roof', label: 'Tile type', value: 'Frankfurt pan tile', status: 'filled', blocking: true,
        source: 'Homeowner, photo agrees',
        reasons: ['Main roof is concrete pan tile in the photos', 'Dormers carry a different type, see the note'],
        ev: [tr(360, 'stated'), ph('p43', 'Concrete pan tiles on the main roof'), ph('p45', 'Close-up of pan tiles')],
        note: 'Dormers are covered with beaver tails. Only the main roof type is entered.',
        flags: [{ code: 'CONFLICT', sev: 'medium', msg: 'Two tile types on one roof: dormers have beaver tails.', action: 'Mark the dormer surfaces as not to cover.', photo: 'p38' }],
      },
      {
        k: 'pitch', group: 'roof', label: 'Roof pitch', value: 'About 40°', status: 'filled', blocking: true,
        source: 'Homeowner estimate (hedged)',
        reasons: ['Only a homeowner estimate exists, no measurement', 'Dormers are flatter'],
        ev: [tr(351, 'hedged')],
        flags: [{ code: 'LOW_CONFIDENCE', sev: 'medium', msg: 'Pitch is a homeowner estimate.', action: 'Ask for a measured pitch or a drone value.' }],
      },
      {
        k: 'tilephoto', group: 'roof', label: 'Photo of a roof tile', value: '1 photo', status: 'filled', blocking: false, photoSlot: 'tile',
        source: 'Consultant photo', reasons: ['Consultant took a spare tile close-up'], ev: [tr(590, 'stated'), ph('p45', 'Pan tile close-up')],
      },
      {
        k: 'cover', group: 'roof', label: 'Roof surfaces to cover', value: 'West face and east face above the dormers', status: 'filled', blocking: false, photoSlot: 'cover',
        source: 'Consultant said so', reasons: ['Spoken inclusions match the photos'], ev: [tr(378, 'stated'), ph('p30', 'West face with solar thermal'), ph('p43', 'Main roof')],
      },
      {
        k: 'nocover', group: 'roof', label: 'Roof surfaces not to cover', value: 'One dormer and the chimney', status: 'needs_check', blocking: false, photoSlot: 'nocover',
        source: 'Consultant said so, no photo', reasons: ['Spoken exclusion exists, no matching photo found'], ev: [tr(393, 'stated')],
        flags: [{ code: 'MISSING_PHOTO', sev: 'medium', msg: 'No photo of the dormer and chimney that are left out.', action: 'Ask for one photo per excluded surface.' }],
      },
      {
        k: 'heritage', group: 'building', label: 'Building listed (heritage)', value: 'No', status: 'filled', blocking: false,
        source: 'Homeowner stated', reasons: ['Stated clearly'], ev: [tr(68, 'stated'), tr(72, 'stated')],
      },
      {
        k: 'ownership', group: 'building', label: 'Ownership', value: null, status: 'missing', blocking: false,
        source: 'Not discussed', reasons: ['No statement about ownership.'], ev: [],
      },
      {
        k: 'scaffold', group: 'building', label: 'Scaffolding can be put up', value: 'Yes, pavement about 2 m wide', status: 'filled', blocking: false,
        source: 'Homeowner and consultant',
        reasons: ['Access stated, scaffolding stood there in 2000'], ev: [tr(516, 'stated'), tr(519, 'stated'), tr(532, 'stated')],
      },
      {
        k: 'scaffoldphoto', group: 'building', label: 'Scaffolding area photos', value: null, status: 'missing', blocking: false, photoSlot: 'scaffold',
        source: 'Consultant said he would photograph', reasons: ['Consultant announced photos, none matched this visit'], ev: [tr(532, 'stated')],
        flags: [{ code: 'MISSING_PHOTO', sev: 'medium', msg: 'No scaffolding area photos.', action: 'Ask for one photo per side that needs scaffolding.' }],
      },
      {
        k: 'cabphoto', group: 'cabinet', label: 'Open meter cabinet photos', value: '1 photo', status: 'filled', blocking: true, photoSlot: 'cabinet',
        source: 'Consultant photo', reasons: ['Consultant took one front and one side view. Only one photo matched.'], ev: [tr(639, 'stated'), ph('p41', 'Modern cabinet with a free meter slot')],
        flags: [{ code: 'LOW_CONFIDENCE', sev: 'info', msg: 'Consultant spoke of two cabinet photos, only one found.', action: 'Check for the side view.' }],
      },
      {
        k: 'replace', group: 'cabinet', label: 'Meter cabinet replacement', value: 'No', status: 'filled', blocking: true,
        source: 'Consultant, photo agrees',
        reasons: ['Consultant said no', 'Cabinet is from 2000 and photo shows a free slot'],
        ev: [tr(653, 'stated'), tr(662, 'stated'), ph('p41', 'Free space in the cabinet')],
      },
      {
        k: 'cabnum', group: 'cabinet', label: 'Meter cabinet number', value: null, status: 'missing', blocking: true,
        source: 'Not visible, not stated', reasons: ['No label visible in the cabinet photo'], ev: [],
        flags: [{ code: 'MISSING_PHOTO', sev: 'blocker', msg: 'No cabinet number.', action: 'Ask for a photo of the cabinet label.' }],
      },
      {
        k: 'meternum', pic: { id: 'meter-180', proofOnly: true, caption: 'Meter display: 1.8.0 reads 48312.7 kWh. The meter number is not visible, and this differs from the 61874 kWh spoken on this visit.' }, group: 'meter', label: 'Meter number', value: '1ESY 1161 842907 (main), 1EBZ 0104 472318', status: 'filled', blocking: true, mask: true,
        source: 'Spoken by the consultant', reasons: ['Read out clearly. Meter photo is not in the set, so no OCR comparison.'], ev: [tr(691, 'stated'), tr(711, 'stated')],
      },
      {
        k: 'm180', group: 'meter', label: 'Reading 1.8.0 (main meter)', value: '61874 kWh (spoken)', status: 'needs_check', blocking: false,
        source: 'Spoken, no meter photo', reasons: ['Consultant photographed the display, photo not in the set'], ev: [tr(698, 'stated'), tr(707, 'stated')],
        flags: [{ code: 'MISSING_PHOTO', sev: 'medium', msg: 'Meter display photo missing.', action: 'Ask for a readable photo of 1.8.0.' }],
      },
      {
        k: 'm280', group: 'meter', label: 'Reading 2.8.0 (feed-in)', value: '112 kWh (spoken)', status: 'needs_check', blocking: false,
        source: 'Spoken, no meter photo', reasons: ['Value comes from the existing micro-PV feed-in'], ev: [tr(725, 'stated')],
      },
      {
        k: 'meters', group: 'meter', label: 'Active meters', value: '2 (main and mother\'s)', status: 'filled', blocking: true,
        source: 'Consultant counted', reasons: ['Consultant saw two meters'], ev: [tr(666, 'stated'), tr(691, 'stated'), tr(711, 'stated')],
        flags: [{ code: 'EXTRA_METER', sev: 'medium', msg: 'A second meter belongs to the mother. Merging means her part loses its own meter.', action: 'Confirm the merge with the family.' }],
      },
      {
        k: 'merge', group: 'meter', label: 'Meters need merging', value: 'Yes', status: 'filled', blocking: false,
        source: 'Consultant', reasons: ['Said clearly that both are merged into one'], ev: [tr(679, 'stated')],
      },
      {
        k: 'change', group: 'meter', label: 'Meter change needed', value: 'Yes', status: 'filled', blocking: false,
        source: 'Consultant', reasons: ['Smart meter from the grid operator'], ev: [tr(737, 'stated')],
      },
      {
        k: 'm14a', group: 'pv', label: '§14a option', value: 'Module 1', status: 'filled', blocking: false,
        source: 'Consultant, customer agrees', reasons: ['One meter, so Module 1. Module 2 needs a separate meter.'], ev: [tr(774, 'stated')],
      },
      {
        k: 'control', pic: { id: 'control-box', proofOnly: true, caption: 'Old cabinet with a disc meter and porcelain fuses. No control box is visible, and it is not the modern cabinet in this visit\'s photos.' }, group: 'pv', label: 'Control box', value: 'Decided by the electrician on site', status: 'deferred', blocking: false,
        source: 'Consultant deferred', reasons: ['"Our electrician decides that on site" is not an answer.'], ev: [tr(787, 'deferred')],
        flags: [{ code: 'DEFERRED', sev: 'medium', msg: 'EEBUS or relay not decided.', action: 'Leave open until the electrician is on site.' }],
      },
      {
        k: 'pv', group: 'pv', label: 'Existing PV', value: 'Yes, 2 x 400 W, 800 W micro-inverter, 2024', status: 'filled', blocking: false,
        source: 'Homeowner, hedged', reasons: ['"I think" lowers confidence', 'No photo of the micro-PV in this visit'], ev: [tr(492, 'hedged'), tr(508, 'stated'), tr(501, 'hedged')],
        flags: [{ code: 'EXISTING_PV', sev: 'high', msg: 'Existing balcony micro-PV must go on the grid operator registration.', action: 'Add the details to the registration.' }],
      },
      {
        k: 'servicebox', group: 'meter', label: 'Service connection box and main fuse', value: '3 x 35 A', status: 'filled', blocking: false, photoSlot: 'box',
        source: 'Photo', reasons: ['Rating is readable on the label'], ev: [ph('p26', 'Label "3 x 35 A"')],
      },
      {
        k: 'poa', group: 'pv', label: 'Power of attorney', value: 'Sent by email later', status: 'deferred', blocking: false,
        source: 'Consultant', reasons: ['Not produced at the visit'], ev: [tr(1719, 'deferred')],
      },
    ],
    extraFlags: [
      { code: 'EXISTING_PV', sev: 'info', msg: 'Solar thermal on the west face, 9 m². Plan around it. If it comes off, 18 kWp are possible.', action: 'Ask whether the solar thermal can be removed.', evidence: [tr(1466, 'stated'), tr(1475, 'stated')] },
      { code: 'LOW_CONFIDENCE', sev: 'info', msg: 'Strong wind on site. Panels have come off before at the neighbours.', action: 'Check the mounting class.', evidence: [tr(339, 'stated')] },
    ],
  },

  {
    id: 'v3',
    n: 3,
    site: 'Mid-terrace house, oil heating',
    title: 'Oil heating to heat pump',
    date: '2026-11-20',
    consultant: 'Speaker 1',
    transcript: 'transcript-3.json',
    scope: 'Heat pump, PV not yet planned',
    notes:
      'Oil heating to be replaced. Three-storey mid-terrace. Customer will talk to a neighbour about another offer before deciding. Date of birth was stated aloud and is masked in this view.',
    keyQuotes: [
      { t: 707, label: 'Cabinet replacement left to the electrician' },
      { t: 1189, label: 'Pitch: roofer said forty' },
      { t: 1497, label: 'Cost about 43,000, subsidy up to 12,000' },
      { t: 1512, label: 'Customer wants a second offer' },
      { t: 1750, label: 'Roofer\'s invoice says 35°, not 40°' },
    ],
    fields: [
      {
        k: 'tile', group: 'roof', label: 'Tile type', value: 'Pantile', status: 'filled', blocking: true,
        source: 'Homeowner stated, photo may disagree',
        reasons: ['Homeowner said red clay pantiles', 'Close-up photo looks scalloped. Could be read as beaver tail.'],
        ev: [tr(1195, 'stated'), ph('p31', 'Scalloped red clay tiles')],
        flags: [{ code: 'LOW_CONFIDENCE', sev: 'medium', msg: 'Photo can be read as beaver tail. Speech says pantile.', action: 'Ask the consultant to confirm the tile type.', photo: 'p31' }],
      },
      {
        k: 'pitch', group: 'roof', label: 'Roof pitch', value: '35°', status: 'filled', blocking: true,
        source: 'Roofer\'s invoice, later correction',
        reasons: ['Invoice value is a document and later than the spoken 40°', 'Later correction wins'],
        ev: [tr(1189, 'hedged', 'Earlier: forty, "I think"'), tr(1750, 'stated')],
        history: [{ by: 'ai', old: '40° (homeowner)', new: '35° (roofer invoice)', reason: 'Later and better source' }],
        flags: [{ code: 'LOW_CONFIDENCE', sev: 'info', msg: 'Invoice not photographed. Value is only what the homeowner read out.', action: 'Ask for a photo of the invoice line.' }],
      },
      {
        k: 'tilephoto', group: 'roof', label: 'Photo of a roof tile', value: '1 photo', status: 'needs_check', blocking: false, photoSlot: 'tile',
        source: 'Photo through a window', reasons: ['Close-up shot through a window frame'], ev: [ph('p31', 'Red clay tiles through a window')],
      },
      {
        k: 'cover', group: 'roof', label: 'Roof surfaces to cover', value: 'Rear roof photo only', status: 'needs_check', blocking: false, photoSlot: 'cover',
        source: 'Photo, not assigned by speech', reasons: ['PV is not planned yet. Which faces to cover is not stated.'], ev: [ph('p21', 'Rear roof with dormer and antenna')],
        flags: [{ code: 'LOW_CONFIDENCE', sev: 'info', msg: 'PV not yet planned, no spoken inclusions.', action: 'Leave in the tray until the planner decides.' }],
      },
      {
        k: 'nocover', group: 'roof', label: 'Roof surfaces not to cover', value: null, status: 'missing', blocking: false, photoSlot: 'nocover',
        source: 'Not discussed', reasons: ['No exclusions mentioned. Solar thermal sits on the roof.'], ev: [tr(148, 'stated')],
      },
      {
        k: 'heritage', group: 'building', label: 'Building listed (heritage)', value: null, status: 'missing', blocking: false,
        source: 'Not discussed', reasons: ['Not asked.'], ev: [],
      },
      {
        k: 'ownership', group: 'building', label: 'Ownership', value: null, status: 'missing', blocking: false,
        source: 'Not discussed', reasons: ['Not asked.'], ev: [],
      },
      {
        k: 'scaffold', group: 'building', label: 'Scaffolding can be put up', value: null, status: 'missing', blocking: false,
        source: 'Question asked, no answer', reasons: ['Consultant asked where it stood last time. No width stated.'], ev: [tr(1197, 'stated')],
        flags: [{ code: 'MISSING_PHOTO', sev: 'medium', msg: 'No access width and no scaffolding photos.', action: 'Ask for the access width and one photo per side.' }],
      },
      {
        k: 'cabphoto', group: 'cabinet', label: 'Open meter cabinet photos', value: '2 photos', status: 'filled', blocking: true, photoSlot: 'cabinet',
        source: 'Consultant photos', reasons: ['Open cabinet with old meter'], ev: [ph('p01', 'Old cabinet, disc meter'), ph('p13', 'Meter close-up')],
        flags: [{ code: 'POOR_PHOTO_QUALITY', sev: 'info', msg: 'Consultant retook the meter photo because of lamp glare. The final photo is readable.', action: 'None.' }],
      },
      {
        k: 'replace', group: 'cabinet', label: 'Meter cabinet replacement', value: 'Not sure', status: 'deferred', blocking: true,
        source: 'Consultant deferred to the electrician',
        reasons: ['"The electrician has to look at that." Not a decision.'], ev: [tr(707, 'deferred'), tr(718, 'hedged'), ph('p01', 'Old cabinet, disc meter')],
        flags: [
          { code: 'DEFERRED', sev: 'high', msg: 'Replacement is open. The old disc meter hints that it is likely.', action: 'Plan an electrician visit before the offer.' },
          { code: 'OUTDATED_CABINET', sev: 'high', msg: 'Old cabinet, disc meter and screw fuses visible.', action: 'Treat as likely replacement in cost planning.', photo: 'p01' },
        ],
      },
      {
        k: 'cabnum', group: 'cabinet', label: 'Meter cabinet number', value: null, status: 'missing', blocking: true,
        source: 'Not visible, not stated', reasons: ['The meter number is not a cabinet number.'], ev: [],
        flags: [{ code: 'MISSING_PHOTO', sev: 'blocker', msg: 'No cabinet number.', action: 'Ask for a photo of the cabinet label.' }],
      },
      {
        k: 'meternum', group: 'meter', label: 'Meter number', value: '1ITR 0057 2148 69', status: 'filled', blocking: true, mask: true,
        source: 'Spoken by the consultant', reasons: ['Read out digit by digit. No OCR for comparison.'], ev: [tr(752, 'stated')],
      },
      {
        k: 'm180', group: 'meter', label: 'Reading 1.8.0', value: 'Spoken 48213, photo 48312.7', status: 'conflict', blocking: false,
        source: 'Speech vs photo, hypothesis',
        reasons: ['Digits differ. 48213 vs 48312.7 looks like a swap, but the photo is a digital display and the visit describes a spinning-disc meter.', 'Treated as a hypothesis, not a fact'],
        ev: [tr(752, 'stated'), ph('p39', 'Digital display 48312.7 kWh')],
        conflict: {
          valueA: '48213 kWh (spoken)', sideA: [tr(752, 'stated')],
          valueB: '48312.7 kWh (photo)', sideB: [ph('p39', 'Digital 1.8.0 display'), ph('p13', 'Disc meter shows 27519.4')],
          hint: 'The photo may belong to another visit. Do not auto-correct either value. Confirm the photo belongs to this house.',
        },
        flags: [{ code: 'READING_MISMATCH', sev: 'high', msg: 'Spoken reading and display photo disagree.', action: 'Ask the consultant which photo is this meter.', photo: 'p39' }],
      },
      {
        k: 'm280', group: 'meter', label: 'Reading 2.8.0', value: 'Not applicable: no feed-in', status: 'not_applicable', blocking: false,
        source: 'No PV installed', reasons: ['PV not yet planned'], ev: [],
      },
      {
        k: 'meters', group: 'meter', label: 'Active meters', value: '1', status: 'filled', blocking: true,
        source: 'Homeowner, consultant asked', reasons: ['Consultant asked about a second meter, homeowner said no'], ev: [tr(765, 'stated'), tr(770, 'stated')],
      },
      {
        k: 'merge', group: 'meter', label: 'Meters need merging', value: 'No', status: 'filled', blocking: false,
        source: 'Follows from one meter', reasons: ['Only one meter'], ev: [tr(770, 'stated')],
      },
      {
        k: 'change', group: 'meter', label: 'Meter change needed', value: null, status: 'needs_check', blocking: false,
        source: 'Not stated', reasons: ['Old disc meter, no statement on exchange'], ev: [tr(718, 'hedged')],
      },
      {
        k: 'm14a', group: 'pv', label: '§14a option', value: 'Module 1', status: 'filled', blocking: false,
        source: 'Customer decided', reasons: ['Customer declined a second meter'], ev: [tr(1588, 'stated'), tr(1600, 'stated')],
      },
      {
        k: 'control', group: 'pv', label: 'Control box', value: 'EEBUS (digital)', status: 'filled', blocking: false,
        source: 'Consultant', reasons: ['Stated clearly, no relay'], ev: [tr(1600, 'stated')],
      },
      {
        k: 'pv', group: 'pv', label: 'Existing PV', value: 'No', status: 'needs_check', blocking: false,
        source: 'Not stated for PV', reasons: ['Only solar thermal was discussed'], ev: [tr(148, 'stated'), tr(200, 'stated')],
        flags: [{ code: 'EXISTING_PV', sev: 'info', msg: 'Three solar thermal collectors on the roof. Not PV, but they take roof area.', action: 'Note the collectors in the layout.' }],
      },
      {
        k: 'servicebox', group: 'meter', label: 'Service connection box and main fuse', value: 'Photo announced, none in set', status: 'missing', blocking: false, photoSlot: 'box',
        source: 'Consultant said so', reasons: ['Grey box below the meter was to be photographed'], ev: [tr(772, 'stated')],
        flags: [{ code: 'FUSE_NOT_VISIBLE', sev: 'medium', msg: 'No photo of the service box, main fuse unknown.', action: 'Ask for a photo of the box.' }],
      },
      {
        k: 'dob', group: 'pv', label: 'Customer date of birth', value: '•• •• ••••', status: 'filled', blocking: false, mask: true,
        source: 'Homeowner stated', reasons: ['Masked in the app and in traces'], ev: [tr(1562, 'stated')],
      },
      {
        k: 'poa', group: 'pv', label: 'Power of attorney', value: 'Collected when the customer decides', status: 'deferred', blocking: false,
        source: 'Consultant', reasons: ['Not produced at the visit'], ev: [tr(1610, 'deferred')],
      },
    ],
    extraFlags: [],
  },
]

// The planner portal shows one visit. The other sample visits stay above for the offline scripts.
export const VISITS = ALL_VISITS.filter((v) => v.id === 'v2')
export const visitById = Object.fromEntries(VISITS.map((v) => [v.id, v]))
