import { dbGet, dbRun, dbExec, initSchema, setSetting, isPostgres, closeDb, DB_ENGINE } from './db.js';
import { hashPassword, buildHindiConfirmation, buildHindiDueReminder } from './utils.js';
import { fileURLToPath } from 'node:url';

function dayOffsetIso(daysFromToday, hour = 8, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function dayOffsetDate(daysFromToday) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

export async function seedDatabase(reset = false) {
  await initSchema();

  const tables = [
    'subsidy_claims', 'machine_emis', 'operator_payroll', 'notifications',
    'maintenance_logs', 'spare_parts', 'payments', 'invoice_items', 'invoices',
    'tool_rentals', 'fuel_logs', 'job_logs', 'bookings', 'fields', 'farmers',
    'small_tools', 'machines', 'equipment_rates', 'villages', 'settings',
    'sessions', 'users',
  ];

  if (reset) {
    if (isPostgres) {
      await dbExec(`TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE;`);
    } else {
      await dbExec('PRAGMA foreign_keys = OFF;');
      for (const t of tables) {
        await dbExec(`DELETE FROM ${t};`);
      }
      await dbExec('PRAGMA foreign_keys = ON;');
    }
  }

  const existingUsers = (await dbGet('SELECT COUNT(*) AS c FROM users'))?.c || 0;
  if (Number(existingUsers) > 0 && !reset) {
    return false;
  }

  const demoPass = hashPassword('dharti123');

  // 1. Settings
  await setSetting('business_name', 'Dharti Agri Rentals', 'Business Name');
  await setSetting('district_name', 'Indore, Madhya Pradesh', 'District');
  await setSetting('bigha_to_acre', '0.625', 'Local Bigha to Acre Conversion Factor (Indore)');
  await setSetting('season_name', 'Rabi 2026 (Wheat)', 'Active Season');
  await setSetting('kharif_mandi_due', '2026-10-31', 'Soybean Mandi Credit Due Date');
  await setSetting('rabi_mandi_due', '2027-04-15', 'Wheat Mandi Credit Due Date');
  await setSetting('gst_rate', '0', 'GST Rate (0% Exempt)');
  await setSetting('default_deposit', '1000', 'Small Tool Security Deposit (₹)');
  await setSetting('late_fee_per_day', '300', 'Small Tool Late Fee / Day (₹)');

  // 2. Villages (near Indore)
  const villageSeed = [
    ['Depalpur', 'देपालपुर', 14, 30, 0, 'Harinarayan Patel', '9826011101'],
    ['Sanwer', 'सांवेर', 18, 35, 0, 'Kailash Verma', '9826011102'],
    ['Mhow', 'महू', 22, 45, 0, 'Ramcharan Yadav', '9826011103'],
    ['Hatod', 'हातोद', 11, 25, 0, 'Mohanlal Choudhary', '9826011104'],
    ['Betma', 'बेटमा', 20, 40, 0, 'Dinesh Patidar', '9826011105'],
    ['Rau', 'राऊ', 10, 20, 0, 'Prakash Sharma', '9826011106'],
    ['Gautampura', 'गौतमपुरा', 28, 50, 0, 'Bhagirath Parmar', '9826011107'],
    ['Kampel', 'कम्पेल', 16, 32, 0, 'Suresh Mandloi', '9826011108'],
  ];
  const vIds = {};
  for (const v of villageSeed) {
    const info = await dbRun(
      `INSERT INTO villages (name, name_hi, distance_km, travel_minutes_base, rain_alert, sarpanch_name, sarpanch_phone)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      v
    );
    vIds[v[0]] = info.lastInsertRowid;
  }

  // 3. Equipment Rates (exact PDF pricing)
  const rateRows = [
    ['tractor_rotavator', 'Tractor + Rotavator', 'ट्रैक्टर + रोटावेटर', 1000, 'hour', 0, 10, 'Includes operator & diesel', null],
    ['seed_drill', 'Seed Drill', 'सीड ड्रिल', 900, 'acre', 0, 12, 'Pulled by tractor + operator', null],
    ['combine_harvester', 'Combine Harvester', 'कम्बाइन हार्वेस्टर', 2000, 'acre', 0, 10, 'Includes operator; auto-bundles straw reaper', 'straw_reaper'],
    ['straw_reaper', 'Straw Reaper', 'स्ट्रॉ रीपर (भूसा मशीन)', 800, 'acre', 0, 10, 'Follows combine harvester (prevents stubble burning)', null],
    ['small_tool', 'Small Tools (Sprayers / Pumps)', 'छोटे उपकरण (स्प्रेयर / पंप)', 300, 'day', 1000, 0, '₹1,000 refundable security deposit', null],
  ];
  for (const r of rateRows) {
    await dbRun(
      `INSERT INTO equipment_rates (category, label, label_hi, default_rate, billing_unit, deposit_amount, group_discount_pct, notes, auto_bundle_category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r
    );
  }

  // 4. Users (Admin, Manager, 10 Operators, 3 Customer logins)
  const addUser = async (params) =>
    (await dbRun(
      `INSERT INTO users (name, phone, email, password_hash, role, village_id, language, hourly_wage)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    )).lastInsertRowid;

  await addUser(['Mahesh Patidar (Owner)', '9826000001', 'admin@dharti.in', demoPass, 'admin', vIds.Depalpur, 'en', 0]);
  const managerId = await addUser(['Rakesh Sharma (Manager)', '9826000002', 'manager@dharti.in', demoPass, 'manager', vIds.Depalpur, 'en', 0]);

  const operatorNames = [
    ['Vikram Solanki', '9826000101', vIds.Depalpur, 160],
    ['Raju Malviya', '9826000102', vIds.Sanwer, 150],
    ['Santosh Parmar', '9826000103', vIds.Hatod, 150],
    ['Mukesh Verma', '9826000104', vIds.Betma, 155],
    ['Kamlesh Yadav', '9826000105', vIds.Mhow, 150],
    ['Gopal Choudhary', '9826000106', vIds.Rau, 165],
    ['Devendra Patel', '9826000107', vIds.Gautampura, 150],
    ['Bharat Rathore', '9826000108', vIds.Kampel, 150],
    ['Shyam Thakur', '9826000109', vIds.Depalpur, 145],
    ['Dinesh Bhilala', '9826000110', vIds.Sanwer, 145],
  ];
  const opIds = [];
  for (let idx = 0; idx < operatorNames.length; idx++) {
    const [name, phone, vid, wage] = operatorNames[idx];
    opIds.push(await addUser([name, phone, `op${idx + 1}@dharti.in`, demoPass, 'operator', vid, 'hi', wage]));
  }

  // 5. Heavy Fleet Inventory (exact PDF counts: 8 tractors, 5 seed drills, 2 combine harvesters, 2 straw reapers)
  const addMachine = async (params) =>
    (await dbRun(
      `INSERT INTO machines (code, name, category, model, status, engine_hours, service_interval_hours, last_service_hours, next_service_hours, purchase_price, daily_emi_share, hourly_fuel_norm, home_village_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    )).lastInsertRowid;

  const mIds = {};
  const tractors = [
    ['TR-01', 'Swaraj 855 FE', 'tractor', 'Swaraj 855 FE (52 HP)', 'busy', 1185, 250, 1000, 1250, 820000, 520, 4.8, vIds.Depalpur],
    ['TR-02', 'Mahindra 575 DI', 'tractor', 'Mahindra 575 DI XP Plus', 'available', 960, 250, 750, 1000, 740000, 470, 4.2, vIds.Sanwer],
    ['TR-03', 'John Deere 5050 D', 'tractor', 'JD 5050 D (50 HP)', 'available', 742, 250, 500, 750, 910000, 580, 4.5, vIds.Hatod],
    ['TR-04', 'Sonalika DI 750 III', 'tractor', 'Sonalika DI 750 (55 HP)', 'busy', 1410, 250, 1200, 1450, 860000, 540, 4.9, vIds.Betma],
    ['TR-05', 'Swaraj 744 XT', 'tractor', 'Swaraj 744 XT (48 HP)', 'available', 620, 250, 500, 750, 720000, 450, 4.1, vIds.Rau],
    ['TR-06', 'Massey 241 DI', 'tractor', 'MF 241 DI (42 HP)', 'maintenance', 1275, 250, 1000, 1250, 680000, 420, 3.8, vIds.Mhow],
    ['TR-07', 'Mahindra Arjun 555', 'tractor', 'Arjun Novo 555 DI', 'available', 512, 250, 500, 750, 890000, 560, 4.7, vIds.Gautampura],
    ['TR-08', 'Eicher 485', 'tractor', 'Eicher 485 (45 HP)', 'available', 830, 250, 750, 1000, 695000, 430, 3.9, vIds.Kampel],
  ];
  for (const t of tractors) mIds[t[0]] = await addMachine([...t, 'Ready for rotavator / drill']);

  const seedDrills = [
    ['SD-01', 'Zero-Till Drill #1', 'seed_drill', 'Fieldking 9-Tyne', 'available', 420, 200, 250, 450, 68000, 0, 0, vIds.Depalpur],
    ['SD-02', 'Zero-Till Drill #2', 'seed_drill', 'Fieldking 9-Tyne', 'available', 380, 200, 200, 400, 68000, 0, 0, vIds.Sanwer],
    ['SD-03', 'Multi-Crop Drill #3', 'seed_drill', 'Dasmesh 11-Tyne', 'busy', 510, 200, 400, 600, 75000, 0, 0, vIds.Hatod],
    ['SD-04', 'Soybean/Wheat Drill #4', 'seed_drill', 'Shaktiman 9-Tyne', 'available', 290, 200, 200, 400, 72000, 0, 0, vIds.Betma],
    ['SD-05', 'Precision Drill #5', 'seed_drill', 'Landforce 11-Tyne', 'available', 180, 200, 0, 200, 78000, 0, 0, vIds.Rau],
  ];
  for (const s of seedDrills) mIds[s[0]] = await addMachine([...s, 'Soybean & wheat row sowing']);

  const combines = [
    ['CH-01', 'Kartar 4000 Combine', 'combine_harvester', 'Kartar 4000 Self-Propelled', 'busy', 895, 200, 750, 950, 2400000, 1450, 11.5, vIds.Depalpur],
    ['CH-02', 'Preet 987 Combine', 'combine_harvester', 'Preet 987 (New - 40% Subsidy)', 'breakdown', 580, 200, 300, 500, 2650000, 1600, 11.0, vIds.Sanwer],
  ];
  for (const c of combines) {
    mIds[c[0]] = await addMachine([...c, c[0] === 'CH-02' ? 'Belt snapped — 80 hrs overdue for service' : 'Primary wheat harvester']);
  }

  const reapers = [
    ['SR-01', 'Vishwakarma Straw Reaper #1', 'straw_reaper', 'Vishwakarma 57-inch', 'available', 310, 180, 200, 380, 340000, 210, 0, vIds.Depalpur],
    ['SR-02', 'Bhagwan Straw Reaper #2', 'straw_reaper', 'Bhagwan Heavy Duty', 'available', 240, 180, 180, 360, 355000, 220, 0, vIds.Sanwer],
  ];
  for (const r of reapers) mIds[r[0]] = await addMachine([...r, 'Auto-bundled after Combine Harvester']);

  // 6. Farmers & Customer Accounts
  const farmerData = [
    ['Ramesh Patel', '9826000201', vIds.Depalpur, 0, null, 25000, 'hi', true],
    ['Suresh Choudhary', '9826000202', vIds.Sanwer, 0, null, 20000, 'hi', true],
    ['Harinarayan Patel (Sarpanch)', '9826000203', vIds.Depalpur, 1, 'Depalpur 20-Family Sangh', 120000, 'hi', true],
    ['Kavita Verma', '9826000204', vIds.Hatod, 0, null, 18000, 'hi', false],
    ['Bablu Yadav', '9826000205', vIds.Mhow, 0, null, 20000, 'hi', false],
    ['Dinesh Patidar', '9826000206', vIds.Betma, 1, 'Betma Kisan Samuh', 80000, 'hi', false],
    ['Mohanlal Parmar', '9826000207', vIds.Gautampura, 0, null, 15000, 'hi', false],
    ['Ganesh Mandloi', '9826000208', vIds.Kampel, 0, null, 20000, 'hi', false],
    ['Anita Bai', '9826000209', vIds.Rau, 0, null, 15000, 'hi', false],
    ['Prakash Sharma', '9826000210', vIds.Rau, 1, 'Rau Wheat Growers', 60000, 'en', false],
  ];
  const fIds = [];
  for (let idx = 0; idx < farmerData.length; idx++) {
    const [name, phone, vid, isGroup, gName, limit, lang, createLogin] = farmerData[idx];
    let uid = null;
    if (createLogin) {
      uid = await addUser([name, phone, `farmer${idx + 1}@dharti.in`, demoPass, 'customer', vid, lang, 0]);
    }
    const info = await dbRun(
      `INSERT INTO farmers (user_id, name, phone, village_id, is_sarpanch_group, group_name, khata_credit_limit, preferred_lang)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [uid, name, phone, vid, isGroup, gName, limit, lang]
    );
    fIds.push(info.lastInsertRowid);
  }

  // 7. Fields (saved once in acres with original bigha conversion)
  const addField = async (params) =>
    (await dbRun(
      `INSERT INTO fields (farmer_id, name, village_id, area_acres, original_input_value, original_input_unit, soil_type)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params
    )).lastInsertRowid;

  const fieldIds = [
    await addField([fIds[0], 'Nala Wala Khet', vIds.Depalpur, 7.5, 12, 'bigha', 'black_cotton']),
    await addField([fIds[0], 'Mandir Ke Paas', vIds.Depalpur, 3.75, 6, 'bigha', 'loamy']),
    await addField([fIds[1], 'Road Side Plot', vIds.Sanwer, 5.0, 8, 'bigha', 'black_cotton']),
    await addField([fIds[2], 'Sangh Cluster A (20 Families)', vIds.Depalpur, 28.0, 28, 'acre', 'black_cotton']),
    await addField([fIds[3], 'Talab Kinara', vIds.Hatod, 4.0, 4, 'acre', 'black_cotton']),
    await addField([fIds[4], 'Pipal Wala Khet', vIds.Mhow, 6.25, 10, 'bigha', 'clay']),
    await addField([fIds[5], 'Betma Samuh Block', vIds.Betma, 18.0, 18, 'acre', 'loamy']),
    await addField([fIds[6], 'Kua Wala Plot', vIds.Gautampura, 3.13, 5, 'bigha', 'black_cotton']),
    await addField([fIds[7], 'Kampel West Field', vIds.Kampel, 4.5, 4.5, 'acre', 'loamy']),
    await addField([fIds[8], 'Bada Khet', vIds.Rau, 2.5, 4, 'bigha', 'black_cotton']),
    await addField([fIds[9], 'East Farm Block', vIds.Rau, 10.0, 10, 'acre', 'loamy']),
  ];

  // 8. Small Tools Store (Battery Sprayers & Water Pumps with QR tokens)
  const toolSeed = [
    ['SP-001', 'QR-DH-SP001', 'Battery Sprayer 16L #1', 'battery_sprayer', 'available', 'good', 300, 1000, null],
    ['SP-002', 'QR-DH-SP002', 'Battery Sprayer 16L #2', 'battery_sprayer', 'checked_out', 'good', 300, 1000, fIds[0]],
    ['SP-003', 'QR-DH-SP003', 'Battery Sprayer 16L #3', 'battery_sprayer', 'checked_out', 'good', 300, 1000, fIds[3]],
    ['SP-004', 'QR-DH-SP004', 'Battery Sprayer 16L #4', 'battery_sprayer', 'damaged', 'damaged', 300, 1000, null],
    ['SP-005', 'QR-DH-SP005', 'Battery Sprayer 16L #5', 'battery_sprayer', 'available', 'good', 300, 1000, null],
    ['SP-006', 'QR-DH-SP006', 'Battery Sprayer 16L #6', 'battery_sprayer', 'available', 'minor_wear', 300, 1000, null],
    ['WP-001', 'QR-DH-WP001', 'Water Pump 5HP Diesel #1', 'water_pump', 'checked_out', 'good', 300, 1000, fIds[4]],
    ['WP-002', 'QR-DH-WP002', 'Water Pump 5HP Diesel #2', 'water_pump', 'available', 'good', 300, 1000, null],
    ['WP-003', 'QR-DH-WP003', 'Water Pump 3HP Electric #3', 'water_pump', 'available', 'good', 300, 1000, null],
    ['WP-004', 'QR-DH-WP004', 'Water Pump 5HP Diesel #4', 'water_pump', 'available', 'good', 300, 1000, null],
  ];
  const toolIds = {};
  for (const t of toolSeed) {
    const info = await dbRun(
      `INSERT INTO small_tools (code, qr_token, name, type, status, condition_status, daily_rate, deposit_amount, current_farmer_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...t, t[0] === 'SP-004' ? 'Cracked tank from late return' : 'Waterproof QR sticker attached']
    );
    toolIds[t[0]] = info.lastInsertRowid;
  }

  // 9. Small Tool Rentals
  const addRental = async (params) =>
    (await dbRun(
      `INSERT INTO tool_rentals (rental_code, tool_id, farmer_id, checkout_date, due_date, returned_date, daily_rate, deposit_collected, checkout_condition, return_condition, days_late, late_fee, damage_fee, damage_notes, deposit_refunded, status, handled_by_user_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    )).lastInsertRowid;

  await addRental(['TRN-1001', toolIds['SP-002'], fIds[0], dayOffsetDate(-1), dayOffsetDate(1), null, 300, 1000, 'good', null, 0, 0, 0, null, 0, 'active', managerId, 'Whitefly spray preventive']);
  await addRental(['TRN-1002', toolIds['SP-003'], fIds[3], dayOffsetDate(-2), dayOffsetDate(0), null, 300, 1000, 'good', null, 0, 0, 0, null, 0, 'active', managerId, 'Due back today evening']);
  await addRental(['TRN-1003', toolIds['WP-001'], fIds[4], dayOffsetDate(-9), dayOffsetDate(-7), null, 300, 1000, 'good', null, 7, 2100, 0, null, 0, 'overdue', managerId, 'Overdue 7 days — follow-up call sent']);
  const returnedRentalId = await addRental([
    'TRN-1004', toolIds['SP-004'], fIds[1], dayOffsetDate(-10), dayOffsetDate(-7), dayOffsetDate(-4),
    300, 1000, 'good', 'damaged', 3, 900, 450, 'Cracked chemical tank — replacement deducted', 0, 'returned', managerId, '3 days late + cracked tank; ₹350 balance billed',
  ]);

  // 10. Bookings
  const addBooking = async (params) =>
    (await dbRun(
      `INSERT INTO bookings (
        booking_code, tracking_token, farmer_id, field_id, village_id, service_category, crop, source,
        voice_transcript, group_batch_id, is_group_rate, requested_date, scheduled_start, scheduled_end,
        travel_buffer_mins, queue_order, status, machine_id, paired_tractor_id, operator_id,
        parent_booking_id, estimated_units, unit_label, unit_rate, estimated_amount, rain_flagged, confirmation_hindi, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    )).lastInsertRowid;

  const b1Conf = buildHindiConfirmation({
    farmerName: 'Ramesh Patel', bookingCode: 'DH-2001', serviceLabelHi: 'ट्रैक्टर + रोटावेटर',
    dateStr: dayOffsetDate(-3), villageNameHi: 'देपालपुर', areaAcres: 7.5, machineCode: 'TR-01', trackingUrl: '/track/TK-2001',
  });
  const b1Id = await addBooking([
    'DH-2001', 'TK-2001', fIds[0], fieldIds[0], vIds.Depalpur, 'tractor_rotavator', 'wheat', 'phone',
    null, null, 0, dayOffsetDate(-3), dayOffsetIso(-3, 6, 0), dayOffsetIso(-3, 10, 0),
    30, 1, 'completed', mIds['TR-01'], null, opIds[0], null, 4, 'hour', 1000, 4000, 0, b1Conf, '12 bigha field — wet black soil section',
  ]);

  const b2Conf = buildHindiConfirmation({
    farmerName: 'Suresh Choudhary', bookingCode: 'DH-2002', serviceLabelHi: 'सीड ड्रिल',
    dateStr: dayOffsetDate(-2), villageNameHi: 'सांवेर', areaAcres: 5.0, machineCode: 'SD-02', trackingUrl: '/track/TK-2002',
  });
  const b2Id = await addBooking([
    'DH-2002', 'TK-2002', fIds[1], fieldIds[2], vIds.Sanwer, 'seed_drill', 'wheat', 'whatsapp_voice',
    'भैया सांवेर रोड वाले खेत में गेहूं बोना है, 8 बीघा जमीन है।', null, 0, dayOffsetDate(-2), dayOffsetIso(-2, 7, 30), dayOffsetIso(-2, 11, 0),
    35, 2, 'completed', mIds['SD-02'], mIds['TR-02'], opIds[1], null, 5, 'acre', 900, 4500, 0, b2Conf, 'Booked from Hindi voice note',
  ]);

  const b3Conf = buildHindiConfirmation({
    farmerName: 'Harinarayan Patel (Sarpanch)', bookingCode: 'DH-2003', serviceLabelHi: 'कम्बाइन हार्वेस्टर',
    dateStr: dayOffsetDate(-1), villageNameHi: 'देपालपुर', areaAcres: 12.0, machineCode: 'CH-01', trackingUrl: '/track/TK-2003',
  });
  const b3Id = await addBooking([
    'DH-2003', 'TK-2003', fIds[2], fieldIds[3], vIds.Depalpur, 'combine_harvester', 'wheat', 'sarpanch_group',
    null, 'GRP-DEP-01', 1, dayOffsetDate(-1), dayOffsetIso(-1, 8, 0), dayOffsetIso(-1, 14, 0),
    30, 3, 'completed', mIds['CH-01'], null, opIds[5], null, 12, 'acre', 1800, 21600, 0, b3Conf, 'Bulk group rate (10% off) applied',
  ]);

  const b4Conf = buildHindiConfirmation({
    farmerName: 'Harinarayan Patel (Sarpanch)', bookingCode: 'DH-2004', serviceLabelHi: 'स्ट्रॉ रीपर (भूसा मशीन)',
    dateStr: dayOffsetDate(0), villageNameHi: 'देपालपुर', areaAcres: 12.0, machineCode: 'SR-01', trackingUrl: '/track/TK-2004', isBundle: true,
  });
  await addBooking([
    'DH-2004', 'TK-2004', fIds[2], fieldIds[3], vIds.Depalpur, 'straw_reaper', 'wheat', 'auto_bundle',
    null, 'GRP-DEP-01', 1, dayOffsetDate(0), dayOffsetIso(0, 14, 0), dayOffsetIso(0, 18, 0),
    30, 4, 'confirmed', mIds['SR-01'], mIds['TR-05'], opIds[4], b3Id, 12, 'acre', 720, 8640, 0, b4Conf, 'Auto-bundled after Combine DH-2003 (prevents stubble burning)',
  ]);

  const b5Conf = buildHindiConfirmation({
    farmerName: 'Ramesh Patel', bookingCode: 'DH-2005', serviceLabelHi: 'ट्रैक्टर + रोटावेटर',
    dateStr: dayOffsetDate(0), villageNameHi: 'देपालपुर', areaAcres: 3.75, machineCode: 'TR-01', trackingUrl: '/track/TK-2005',
  });
  await addBooking([
    'DH-2005', 'TK-2005', fIds[0], fieldIds[1], vIds.Depalpur, 'tractor_rotavator', 'wheat', 'farmer_app',
    null, null, 0, dayOffsetDate(0), dayOffsetIso(0, 7, 0), dayOffsetIso(0, 9, 30),
    30, 5, 'in_progress', mIds['TR-01'], null, opIds[0], null, 2.5, 'hour', 1000, 2500, 0, b5Conf, 'Morning slot — operator en route',
  ]);

  const b6Conf = buildHindiConfirmation({
    farmerName: 'Kavita Verma', bookingCode: 'DH-2006', serviceLabelHi: 'सीड ड्रिल',
    dateStr: dayOffsetDate(0), villageNameHi: 'हातोद', areaAcres: 4.0, machineCode: 'SD-03', trackingUrl: '/track/TK-2006',
  });
  await addBooking([
    'DH-2006', 'TK-2006', fIds[3], fieldIds[4], vIds.Hatod, 'seed_drill', 'wheat', 'phone',
    null, null, 0, dayOffsetDate(0), dayOffsetIso(0, 10, 30), dayOffsetIso(0, 13, 30),
    25, 6, 'dispatched', mIds['SD-03'], mIds['TR-04'], opIds[3], null, 4, 'acre', 900, 3600, 0, b6Conf, 'Dispatched after TR-04 finishes travel buffer',
  ]);

  const b7Conf = buildHindiConfirmation({
    farmerName: 'Bablu Yadav', bookingCode: 'DH-2007', serviceLabelHi: 'कम्बाइन हार्वेस्टर',
    dateStr: dayOffsetDate(0), villageNameHi: 'महू', areaAcres: 6.25, machineCode: 'CH-02', trackingUrl: '/track/TK-2007',
  });
  const b7Id = await addBooking([
    'DH-2007', 'TK-2007', fIds[4], fieldIds[5], vIds.Mhow, 'combine_harvester', 'wheat', 'phone',
    null, null, 0, dayOffsetDate(0), dayOffsetIso(0, 11, 0), dayOffsetIso(0, 15, 0),
    45, 7, 'confirmed', mIds['CH-02'], null, opIds[1], null, 6.25, 'acre', 2000, 12500, 0, b7Conf, 'Waiting behind CH-02 breakdown repair',
  ]);

  await addBooking([
    'DH-2008', 'TK-2008', fIds[5], fieldIds[6], vIds.Betma, 'seed_drill', 'soybean', 'whatsapp_voice',
    'नमस्ते, बेटमा समूह के 5 किसानों को शुक्रवार को सीड ड्रिल चाहिए, लगभग 18 एकड़।',
    'GRP-BET-02', 1, dayOffsetDate(2), null, null, 40, 8, 'draft', null, null, null, null, 18, 'acre', 792, 14256, 0, null, 'AI transcript ready for manager approval',
  ]);
  await addBooking([
    'DH-2009', 'TK-2009', fIds[6], fieldIds[7], vIds.Gautampura, 'tractor_rotavator', 'wheat', 'missed_call',
    null, null, 0, dayOffsetDate(1), null, null, 50, 9, 'pending', null, null, null, null, 3, 'hour', 1000, 3000, 0, null, 'Missed-call callback logged automatically',
  ]);
  await addBooking([
    'DH-2010', 'TK-2010', fIds[7], fieldIds[8], vIds.Kampel, 'combine_harvester', 'wheat', 'phone',
    null, null, 0, dayOffsetDate(1), dayOffsetIso(1, 8, 0), dayOffsetIso(1, 12, 0), 32, 10, 'confirmed', mIds['CH-01'], null, opIds[5], null, 4.5, 'acre', 2000, 9000, 0, null, 'Harvester confirmed — bundle straw reaper',
  ]);
  await addBooking([
    'DH-2011', 'TK-2011', fIds[8], fieldIds[9], vIds.Rau, 'tractor_rotavator', 'wheat', 'farmer_app',
    null, null, 0, dayOffsetDate(1), dayOffsetIso(1, 9, 0), dayOffsetIso(1, 11, 30), 20, 11, 'confirmed', mIds['TR-03'], null, opIds[2], null, 2.5, 'hour', 1000, 2500, 0, null, 'Scheduled tomorrow morning',
  ]);
  await addBooking([
    'DH-2012', 'TK-2012', fIds[9], fieldIds[10], vIds.Rau, 'seed_drill', 'wheat', 'sarpanch_group',
    null, 'GRP-RAU-03', 1, dayOffsetDate(2), dayOffsetIso(2, 7, 0), dayOffsetIso(2, 12, 0), 20, 12, 'confirmed', mIds['SD-05'], mIds['TR-08'], opIds[7], null, 10, 'acre', 792, 7920, 0, null, 'Rau Wheat Growers contract rate',
  ]);

  // 11. Job Logs
  const addJobLog = async (params) =>
    dbRun(
      `INSERT INTO job_logs (booking_id, machine_id, operator_id, start_hour_meter, end_hour_meter, worked_hours, idle_stuck_hours, idle_reason, actual_area_acres, billable_units, billable_amount, farmer_signed_name, completed_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    );
  await addJobLog([b1Id, mIds['TR-01'], opIds[0], 1180.0, 1185.0, 4.0, 1.0, 'Stuck in wet black soil near nala — deducted from bill', 7.2, 4.0, 4000, 'Ramesh Patel', dayOffsetIso(-3, 11, 15), 'Farmer signed off on 4 billable hrs (1 hr stuck excluded)']);
  await addJobLog([b2Id, mIds['SD-02'], opIds[1], 955.5, 960.0, 4.5, 0.0, null, 5.0, 5.0, 4500, 'Suresh Choudhary', dayOffsetIso(-2, 12, 10), 'Clean straight-row wheat sowing']);
  await addJobLog([b3Id, mIds['CH-01'], opIds[5], 888.0, 895.0, 7.0, 0.5, 'Unloading trolley wait', 12.0, 12.0, 21600, 'Harinarayan Patel', dayOffsetIso(-1, 15, 20), 'Wheat harvested cleanly; straw reaper auto-scheduled']);

  // 12. Fuel Logs
  const addFuel = async (params) =>
    dbRun(
      `INSERT INTO fuel_logs (machine_id, booking_id, operator_id, liters, cost_per_liter, total_cost, meter_reading, filled_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    );
  await addFuel([mIds['TR-01'], b1Id, opIds[0], 22, 94, 2068, 1180, dayOffsetIso(-3, 6, 0), 'Full tank before Depalpur job']);
  await addFuel([mIds['TR-02'], b2Id, opIds[1], 18, 94, 1692, 955.5, dayOffsetIso(-2, 7, 15), 'HP Pump Sanwer']);
  await addFuel([mIds['CH-01'], b3Id, opIds[5], 78, 94, 7332, 888, dayOffsetIso(-1, 7, 45), 'Combine drum fill']);
  await addFuel([mIds['TR-04'], null, opIds[3], 25, 94, 2350, 1408, dayOffsetIso(0, 6, 30), 'Morning dispatch refill']);
  await addFuel([mIds['CH-02'], b7Id, opIds[1], 45, 94, 4230, 578, dayOffsetIso(-2, 16, 0), 'Pre-harvest fill']);

  // 13. Consolidated 0% GST Invoices & Payments
  const addInvoice = async (params) =>
    (await dbRun(
      `INSERT INTO invoices (invoice_no, farmer_id, village_id, season_label, subtotal, gst_rate, total_amount, paid_amount, due_amount, due_date, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      params
    )).lastInsertRowid;
  const addItem = async (params) =>
    dbRun(
      `INSERT INTO invoice_items (invoice_id, booking_id, tool_rental_id, description, quantity, unit, rate, amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    );
  const addPayment = async (params) =>
    dbRun(
      `INSERT INTO payments (invoice_id, farmer_id, amount, mode, reference_no, paid_at, recorded_by_user_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    );

  const inv1 = await addInvoice(['INV-2026-101', fIds[0], vIds.Depalpur, 'Rabi 2026 (Wheat)', 4000, 4000, 1500, 2500, '2027-04-15', 'partial', 'Balance payable after wheat mandi sale', dayOffsetIso(-3, 12, 0)]);
  await addItem([inv1, b1Id, null, 'Tractor + Rotavator (TR-01) — DH-2001 (1 hr stuck excluded)', 4, 'hour', 1000, 4000]);
  await addPayment([inv1, fIds[0], 1500, 'cash', 'CSH-901', dayOffsetIso(-3, 12, 30), opIds[0], 'Advance cash in field']);

  const inv2 = await addInvoice(['INV-2026-102', fIds[1], vIds.Sanwer, 'Rabi 2026 (Wheat)', 4850, 4850, 4850, 0, '2027-04-15', 'paid', 'Paid in full via UPI', dayOffsetIso(-2, 13, 0)]);
  await addItem([inv2, b2Id, null, 'Seed Drill (SD-02) — DH-2002 (5.0 acres)', 5, 'acre', 900, 4500]);
  await addItem([inv2, null, returnedRentalId, 'Sprayer SP-004 Late/Damage balance after ₹1,000 deposit', 1, 'flat', 350, 350]);
  await addPayment([inv2, fIds[1], 4850, 'upi', 'UPI-482910293', dayOffsetIso(-1, 18, 0), managerId, 'Settled via PhonePe']);

  const inv3 = await addInvoice(['INV-2026-103', fIds[2], vIds.Depalpur, 'Rabi 2026 (Wheat)', 21600, 21600, 10000, 11600, '2027-04-15', 'partial', 'Depalpur Sarpanch group khata — post-mandi settlement', dayOffsetIso(-1, 16, 0)]);
  await addItem([inv3, b3Id, null, 'Combine Harvester (CH-01) — DH-2003 (Group 10% off)', 12, 'acre', 1800, 21600]);
  await addPayment([inv3, fIds[2], 10000, 'upi', 'UPI-774519082', dayOffsetIso(-1, 17, 15), managerId, 'First installment']);

  const inv4 = await addInvoice(['INV-2026-104', fIds[4], vIds.Mhow, 'Rabi 2026 (Wheat)', 6400, 6400, 0, 6400, '2027-04-15', 'unpaid', 'Wheat sowing khata balance', dayOffsetIso(-12, 10, 0)]);
  await addItem([inv4, null, null, 'Tractor + Rotavator (previous sowing)', 6.4, 'hour', 1000, 6400]);

  const inv5 = await addInvoice(['INV-2026-105', fIds[5], vIds.Betma, 'Rabi 2026 (Wheat)', 9200, 9200, 2000, 7200, '2027-04-15', 'partial', 'Betma Kisan Samuh khata', dayOffsetIso(-10, 11, 0)]);
  await addItem([inv5, null, null, 'Seed Drill group sowing (11.5 acres)', 11.5, 'acre', 800, 9200]);
  await addPayment([inv5, fIds[5], 2000, 'cash', 'CSH-844', dayOffsetIso(-9, 14, 0), managerId, 'Partial cash']);

  const inv6 = await addInvoice(['INV-2026-106', fIds[6], vIds.Gautampura, 'Rabi 2026 (Wheat)', 3800, 3800, 0, 3800, '2027-04-15', 'unpaid', 'Gautampura khata due', dayOffsetIso(-7, 12, 0)]);
  await addItem([inv6, null, null, 'Tractor + Rotavator (3.8 hrs)', 3.8, 'hour', 1000, 3800]);

  // 14. Spare Parts
  const addPart = async (params) =>
    (await dbRun(
      `INSERT INTO spare_parts (sku, name, category, quantity, min_threshold, unit_cost, last_restocked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params
    )).lastInsertRowid;

  const beltId = await addPart(['SP-BELT-CH', 'Combine Harvester Main Drive Belt', 'Harvester', 0, 3, 2850, dayOffsetDate(-60)]);
  await addPart(['SP-BLADE-ROT', 'Rotavator L-Type Blades (Set of 12)', 'Tractor', 4, 6, 1650, dayOffsetDate(-30)]);
  await addPart(['SP-FILTER-OIL', 'Engine Oil Filter (Universal 50HP)', 'Engine', 8, 5, 420, dayOffsetDate(-15)]);
  await addPart(['SP-TANK-SPR', 'Battery Sprayer 16L Tank Shell', 'Small Tools', 1, 3, 450, dayOffsetDate(-45)]);
  await addPart(['SP-BEARING-SD', 'Seed Drill Furrow Bearing', 'Seed Drill', 10, 4, 310, dayOffsetDate(-20)]);
  await addPart(['SP-NOZZLE-KIT', 'Sprayer Brass Nozzle Kit', 'Small Tools', 6, 3, 190, dayOffsetDate(-25)]);

  // 15. Maintenance Logs
  const addMaint = async (params) =>
    dbRun(
      `INSERT INTO maintenance_logs (machine_id, type, severity, status, engine_hours_at_event, description, reported_by_user_id, parts_cost, labor_cost, spare_part_id, created_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    );
  await addMaint([mIds['CH-02'], 'breakdown', 'critical', 'open', 580, 'Main drive belt snapped mid-field! Last preventive service was overdue by 80 engine hours. Out of stock in store.', opIds[1], 2850, 1200, beltId, dayOffsetIso(0, 8, 15), null]);
  await addMaint([mIds['TR-06'], 'preventive', 'medium', 'in_progress', 1275, '250-hour engine oil & filter preventive maintenance', managerId, 1850, 600, null, dayOffsetIso(-1, 14, 0), null]);
  await addMaint([mIds['TR-01'], 'preventive', 'low', 'resolved', 1000, 'Scheduled 250-hr service completed', managerId, 1600, 500, null, dayOffsetIso(-20, 10, 0), dayOffsetIso(-19, 15, 0)]);

  // 16. Operator Payroll
  const addPayroll = async (params) =>
    dbRun(
      `INSERT INTO operator_payroll (operator_id, period_label, logged_hours, jobs_completed, hourly_rate, bonus, gross_pay, status, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    );
  await addPayroll([opIds[0], 'December 2026', 92, 18, 160, 500, 15220, 'pending', null]);
  await addPayroll([opIds[1], 'December 2026', 84, 15, 150, 0, 12600, 'pending', null]);
  await addPayroll([opIds[5], 'December 2026', 110, 14, 165, 1000, 19150, 'paid', dayOffsetDate(-2)]);
  await addPayroll([opIds[3], 'December 2026', 76, 13, 155, 0, 11780, 'pending', null]);
  await addPayroll([opIds[2], 'December 2026', 68, 11, 150, 0, 10200, 'paid', dayOffsetDate(-2)]);

  // 17. Tractor & Harvester Loan EMIs
  const addEmi = async (params) =>
    dbRun(
      `INSERT INTO machine_emis (machine_id, lender, emi_amount, due_date, month_label, status, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params
    );
  await addEmi([mIds['TR-01'], 'HDFC Agri Finance', 16200, '2027-01-05', 'January 2027', 'pending', null]);
  await addEmi([mIds['TR-03'], 'SBI Tractor Loan', 18400, '2027-01-07', 'January 2027', 'pending', null]);
  await addEmi([mIds['CH-01'], 'Mahindra Finance', 42500, '2027-01-10', 'January 2027', 'pending', null]);
  await addEmi([mIds['CH-02'], 'Kotak Agri Loan', 46800, '2027-01-12', 'January 2027', 'pending', null]);
  await addEmi([mIds['TR-01'], 'HDFC Agri Finance', 16200, '2026-12-05', 'December 2026', 'paid', '2026-12-05']);
  await addEmi([mIds['CH-01'], 'Mahindra Finance', 42500, '2026-12-10', 'December 2026', 'paid', '2026-12-10']);

  // 18. 40% Govt Subsidy Claims
  const addSubsidy = async (params) =>
    dbRun(
      `INSERT INTO subsidy_claims (machine_id, scheme_name, claim_pct, machine_cost, claim_amount, status, application_no, expected_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params
    );
  await addSubsidy([mIds['CH-02'], 'SMAM Custom Hiring Center — MP Govt 40% Subsidy', 40, 2650000, 1060000, 'approved', 'MP-SMAM-2026-0419', '2027-02-20', 'Field verification passed; awaiting DBT disbursement']);
  await addSubsidy([mIds['SR-02'], 'Crop Residue Management (CRM) — 40% Subsidy', 40, 355000, 142000, 'verified', 'MP-CRM-2026-0882', '2027-03-10', 'Invoice & chassis photos verified by Indore agri officer']);

  // 19. Notifications log
  const addNotif = async (params) =>
    dbRun(
      `INSERT INTO notifications (recipient_type, farmer_id, booking_id, channel, language, message, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params
    );
  await addNotif(['farmer', fIds[0], b1Id, 'whatsapp', 'hi', b1Conf, 'sent']);
  await addNotif(['farmer', fIds[2], b3Id, 'whatsapp', 'hi', b4Conf, 'sent']);
  await addNotif(['farmer', fIds[0], null, 'sms', 'hi', buildHindiDueReminder({ farmerName: 'Ramesh Patel', invoiceNo: 'INV-2026-101', dueAmount: 2500, dueDate: '2027-04-15' }), 'sent']);
  await addNotif(['mechanic', null, b7Id, 'system', 'en', 'URGENT: Combine Harvester CH-02 drive belt snapped mid-field. Waiting farmers notified.', 'sent']);

  return true;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  const reset = process.argv.includes('--reset');
  seedDatabase(reset)
    .then((didSeed) => {
      console.log(
        didSeed
          ? `Dharti Agri Rentals (${DB_ENGINE}) database seeded successfully.`
          : `Database (${DB_ENGINE}) already contains data (use --reset to re-seed).`
      );
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
