
/**
 * SyncMasterData.gs
 * Sheet Mitra -> Notion DB Role Mitra + DB Personil Mandor & Vendor.
 * Relasi proyek submission ditulis langsung ke Uji RM oleh SyncJawaban.gs; tidak ke DB Personil.
 * Requires the existing helpers in Kode.gs and Sync.gs:
 * getProp_, openSheet_, notion_, queryAll_, prop_, plain_, readSinkron_, applyOne_, clearCache.
 *
 * This file does NOT change Index.html or the existing form UI.
 */

const MASTER_DB_MITRA_ID = '1f5fcff5-17f1-80d5-bf57-d054134635ef';
const MASTER_DB_ROLE_ID  = '406fcff5-17f1-806b-ac3e-ea75d6165f19';
const MASTER_DB_PROJECT_ID = '1e2fcff5-17f1-800e-bdf2-d05ffba96ca1';
const MASTER_COL_PERSON_ID = 'ID Halaman Notion Mitra';
const MASTER_COL_PARENT_ID = 'ID Halaman Notion Parent Mitra';
const MASTER_COL_ROLE_ID = 'ID Halaman Notion Role';
const MASTER_COL_SYNC = 'Status Sync Master';

function masterNorm_(v) {
  return String(v == null ? '' : v).trim().toLocaleLowerCase('id');
}
function masterDigits_(v) {
  let d = String(v == null ? '' : v).replace(/\D/g, '');
  if (d.indexOf('62') === 0) d = '0' + d.slice(2);
  return d;
}
function masterTitle_(page, titleProp) {
  return plain_(prop_(page, titleProp), () => '');
}
function masterMapForMitra_() {
  const groups = readSinkron_();
  const g = groups.find(x => x.tujuan === 'mitra' && x.dbId === MASTER_DB_MITRA_ID.replace(/-/g, ''));
  if (!g) throw new Error('Pemetaan Mitra pada tab Sinkron tidak ditemukan.');
  const byCol = {};
  g.maps.forEach(m => { byCol[m.col.toLowerCase()] = m; });
  ['tipe', 'jenis vendor', 'lokasi'].forEach(k => {
    if (!byCol[k]) throw new Error('Pemetaan kolom ' + k + ' tidak ditemukan di tab Sinkron.');
  });
  return byCol;
}
function masterRoleKey_(tipe, jenis, lokasi) {
  return [masterNorm_(tipe), masterNorm_(jenis), masterNorm_(lokasi)].join('|');
}
function masterRoleFromPage_(page, maps) {
  const title = masterTitle_(page, 'Name');
  if (!title) return null;
  const tipe = applyOne_(maps['tipe'], title);
  const jenis = applyOne_(maps['jenis vendor'], title);
  const lokasi = applyOne_(maps['lokasi'], title);
  if (!tipe) return null;
  return { id: page.id, title: title, tipe: tipe, jenis: jenis, lokasi: lokasi,
    key: masterRoleKey_(tipe, jenis, lokasi) };
}
function masterTitleCase_(v) {
  return normalizeRoleLabel_(v);
}
function masterShortLocation_(lokasi) {
  const v = masterNorm_(lokasi);
  if (v === 'bandung' || v === 'bdg') return 'Bdg';
  if (v === 'jakarta' || v === 'jkt') return 'Jkt';
  return String(lokasi || '').trim();
}
function masterRoleTitle_(tipe, jenis, lokasi, mapJenis) {
  const t = String(tipe || '').trim();
  const loc = masterShortLocation_(lokasi);
  if (masterNorm_(t) === 'mandor') return 'Mandor Sipil' + (loc ? ' ' + loc : '');
  const normalizedJenis = String(jenis || '').trim();
  if (!normalizedJenis) throw new Error('Jenis Vendor kosong; role tidak dapat dibuat.');
  // Reverse the existing Notion -> Sheet substitutions (e.g. Furniture -> Furnitur).
  let notionJenis = normalizedJenis;
  const replacements = mapJenis.ganti || {};
  Object.keys(replacements).some(k => {
    if (k !== '*' && masterNorm_(replacements[k]) === masterNorm_(normalizedJenis)) {
      notionJenis = masterTitleCase_(k);
      return true;
    }
    return false;
  });
  return notionJenis + (loc ? ' - ' + loc : '');
}
function masterCreateRole_(title) {
  const page = notion_('post', 'pages', {
    parent: { database_id: MASTER_DB_ROLE_ID },
    properties: { Name: { title: [{ text: { content: title.slice(0, 2000) } }] } }
  });
  return { id: page.id, title: title };
}
function masterGetRoleIndex_() {
  const maps = masterMapForMitra_();
  const pages = queryAll_(MASTER_DB_ROLE_ID);
  const index = {}, byId = {};
  pages.forEach(p => {
    const r = masterRoleFromPage_(p, maps);
    if (!r) return;
    byId[r.id] = r;
    if (!index[r.key]) index[r.key] = r;
  });
  return { index: index, byId: byId, maps: maps };
}
function masterExistingPersonIndex_() {
  const pages = queryAll_(MASTER_DB_MITRA_ID);
  const byName = {}, byId = {};
  pages.forEach(p => {
    const name = masterTitle_(p, 'Nama');
    if (!name) return;
    const phoneProp = prop_(p, 'Phone');
    const phone = phoneProp && phoneProp.type === 'phone_number' ? phoneProp.phone_number || '' : '';
    const rel = prop_(p, 'DB Role Mitra');
    const roleIds = rel && rel.type === 'relation' ? rel.relation.map(x => x.id) : [];
    const parentProp = prop_(p, 'Parent item');
    const parentRel = parentProp && parentProp.type === 'relation' ? parentProp.relation : [];
    const childProp = prop_(p, 'Sub-item');
    const childRel = childProp && childProp.type === 'relation' ? childProp.relation : [];
    const rec = { id: p.id, name: name, phone: phone, roleIds: roleIds,
      parentId: parentRel.length ? parentRel[0].id : '', subItemIds: childRel.map(x => x.id) };
    const k = masterNorm_(name);
    (byName[k] = byName[k] || []).push(rec);
    byId[p.id] = rec;
  });
  byName.byId = byId;
  return byName;
}
function masterMatchPerson_(byName, name, phone, roleId) {
  const candidates = byName[masterNorm_(name)] || [];
  if (phone) {
    const digits = masterDigits_(phone);
    return candidates.filter(p => p.phone && masterDigits_(p.phone) === digits);
  }
  // With no phone number, only match if the same name already has this role relation.
  return candidates.filter(p => p.roleIds.indexOf(roleId) >= 0);
}

/** Salin properti identitas yang bisa ditulis; relasi role/parent-child tidak ikut disalin. */
function masterCopyParentProperties_(page) {
  const source = page && page.properties || {}, out = {};
  Object.keys(source).forEach(name => {
    if (['DB Role Mitra', 'Parent item', 'Sub-item'].indexOf(name) >= 0) return;
    const p = source[name], type = p && p.type, value = p && p[type];
    if (value == null) return;
    let copied;
    if (type === 'title' || type === 'rich_text') {
      copied = (value || []).map(item => {
        const content = item.plain_text || (item.text && item.text.content) || '';
        if (!content) return null;
        const text = { content: content.slice(0, 2000) };
        if (item.text && item.text.link) text.link = item.text.link;
        return { type: 'text', text: text };
      }).filter(Boolean);
    } else if (type === 'select' || type === 'status') {
      copied = value ? { name: value.name } : null;
    } else if (type === 'multi_select') {
      copied = (value || []).map(item => ({ name: item.name }));
    } else if (type === 'date') {
      copied = value ? { start: value.start, end: value.end || null, time_zone: value.time_zone || null } : null;
    } else if (['number', 'checkbox', 'url', 'email', 'phone_number'].indexOf(type) >= 0) {
      copied = value;
    } else return;
    if (copied !== null) out[name] = { [type]: copied };
  });
  return out;
}

/** Buat Parent kosong dari properti legacy, lalu pindahkan halaman legacy menjadi Child. */
function masterConvertLegacyToParent_(legacyId, existingPeople, fallbackPhone) {
  const legacy = notion_('get', 'pages/' + legacyId);
  const name = masterTitle_(legacy, 'Nama');
  if (!name) throw new Error('Nama halaman legacy kosong; Parent tidak dapat dibuat.');
  const properties = masterCopyParentProperties_(legacy);
  const parent = notion_('post', 'pages', {
    parent: { database_id: MASTER_DB_MITRA_ID },
    properties: properties
  });
  // Page ID legacy dipertahankan sebagai Child; hanya relasi Parent yang ditambahkan.
  notion_('patch', 'pages/' + legacyId, {
    properties: { 'Parent item': { relation: [{ id: parent.id }] } }
  });
  const old = existingPeople.byId[legacyId];
  const phone = (old && old.phone) || fallbackPhone || '';
  const parentRec = { id: parent.id, name: name, phone: phone, roleIds: [], parentId: '', subItemIds: [legacyId] };
  existingPeople.byId[parent.id] = parentRec;
  (existingPeople[masterNorm_(name)] = existingPeople[masterNorm_(name)] || []).push(parentRec);
  if (old) old.parentId = parent.id;
  return parent.id;
}

function masterCreateParentShell_(name, phone) {
  const properties = { Nama: { title: [{ text: { content: String(name || '').slice(0, 2000) } }] } };
  if (phone) properties.Phone = { phone_number: phone };
  const page = notion_('post', 'pages', {
    parent: { database_id: MASTER_DB_MITRA_ID },
    properties: properties
  });
  return page.id;
}

function masterCreatePerson_(group) {
  const props = {
    Nama: { title: [{ text: { content: group.name.slice(0, 2000) } }] },
    'DB Role Mitra': { relation: group.roleIds.map(id => ({ id: id })) }
  };
  if (group.parentId) props['Parent item'] = { relation: [{ id: group.parentId }] };
  if (group.phone) props.Phone = { phone_number: group.phone };
  const page = notion_('post', 'pages', {
    parent: { database_id: MASTER_DB_MITRA_ID },
    properties: props
  });
  return page.id;
}
function masterUpdatePerson_(group) {
  const props = {
    'DB Role Mitra': { relation: group.roleIds.map(id => ({ id: id })) }
  };
  if (group.name) props.Nama = { title: [{ text: { content: group.name.slice(0, 2000) } }] };
  if (group.phone) props.Phone = { phone_number: group.phone };
  notion_('patch', 'pages/' + group.pageId, { properties: props });
  return group.pageId;
}


/** Key pencocokan master + submission, termasuk Parent Page ID agar halaman bernama sama tidak tertukar. */
function masterSubmissionKey_(name, tipe, jenis, lokasi, phone, parentId) {
  return [
    masterNorm_(name), masterNorm_(tipe),
    masterNorm_(tipe) === 'vendor' ? masterNorm_(jenis) : '',
    masterNorm_(lokasi), masterDigits_(phone), String(parentId || '').trim()
  ].join('|');
}

/** Tambahkan kandidat master ke tab Mitra (schema lama, tanpa kolom baru). */
function appendSubmissionMitraRows_(payload) {
  const sh = openSheet_(getProp_('SHEET_NAME') || 'Mitra');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let lastCol = sh.getLastColumn();
    const head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(x => String(x).trim());
    if (!head.some(x => masterNorm_(x) === masterNorm_(MASTER_COL_PARENT_ID))) {
      lastCol++;
      sh.getRange(1, lastCol).setValue(MASTER_COL_PARENT_ID).setFontWeight('bold');
      head.push(MASTER_COL_PARENT_ID);
    }
    const col = {};
    head.forEach((h, i) => { col[masterNorm_(h)] = i; });
    ['nama', 'tipe', 'jenis vendor', 'lokasi', 'no telp', masterNorm_(MASTER_COL_PERSON_ID), masterNorm_(MASTER_COL_ROLE_ID), masterNorm_(MASTER_COL_SYNC)].forEach(k => {
      if (col[k] === undefined) throw new Error('Kolom tab Mitra tidak ditemukan: ' + k);
    });
    const mapJenis = masterMapForMitra_()['jenis vendor'];
    const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getDisplayValues() : [];
    const matchesByKey = {};
    rows.forEach((row, i) => {
      const parentId = String(row[col[masterNorm_(MASTER_COL_PARENT_ID)]] || '').trim();
      const personId = String(row[col[masterNorm_(MASTER_COL_PERSON_ID)]] || '').trim();
      // ID yang dikirim form bisa berupa Parent (pilihan baru) atau Child (pilihan/cache legacy).
      const ids = [parentId, personId].filter((id, index, all) => id && all.indexOf(id) === index);
      ids.forEach(id => {
        const key = masterSubmissionKey_(row[col.nama], row[col.tipe], row[col['jenis vendor']], row[col.lokasi], row[col['no telp']], id);
        (matchesByKey[key] = matchesByKey[key] || []).push(i + 2);
      });
    });
    const add = [], statusCol = col[masterNorm_(MASTER_COL_SYNC)] + 1;
    (payload.mitra || []).forEach(m => {
      const tipe = String(m.tipe || '').trim();
      const jenis = masterNorm_(tipe) === 'vendor' ? applyOne_(mapJenis, String(m.jenis || '').trim()) : '';
      const parentId = String(m.mitraPageId || '').trim();
      const submittedRoleId = String(m.roleId || '').trim();
      const key = masterSubmissionKey_(m.nama, tipe, jenis, payload.lokasi, m.telp, parentId);
      if (!m.nama || !tipe) return;
      const existingRows = matchesByKey[key] || [];
      if (existingRows.length) {
        // Tandai ulang agar relasi proyek terbaru ikut diproses, tanpa membuat baris master duplikat.
        existingRows.filter(rn => rn > 0).forEach(rn => {
          if (submittedRoleId) sh.getRange(rn, col[masterNorm_(MASTER_COL_ROLE_ID)] + 1).setValue(submittedRoleId);
          sh.getRange(rn, statusCol).setValue('PENDING');
        });
        return;
      }
      const rec = {};
      rec[col.nama] = String(m.nama).trim();
      rec[col.tipe] = tipe;
      rec[col['jenis vendor']] = jenis;
      rec[col.lokasi] = String(payload.lokasi || '').trim();
      rec[col['no telp']] = String(m.telp || '').trim();
      rec[col[masterNorm_(MASTER_COL_PERSON_ID)]] = '';
      rec[col[masterNorm_(MASTER_COL_ROLE_ID)]] = submittedRoleId;
      rec[col[masterNorm_(MASTER_COL_PARENT_ID)]] = parentId;
      rec[col[masterNorm_(MASTER_COL_SYNC)]] = 'PENDING';
      const row = new Array(head.length).fill('');
      Object.keys(rec).forEach(i => { row[Number(i)] = rec[i]; });
      add.push(row);
      matchesByKey[key] = [-1];
    });
    if (add.length) {
      const start = sh.getLastRow() + 1;
      const phoneCol = col['no telp'] + 1;
      sh.getRange(start, phoneCol, add.length, 1).setNumberFormat('@');
      sh.getRange(start, 1, add.length, head.length).setValues(add);
    }
    clearCache();
    return add.length;
  } finally {
    lock.releaseLock();
  }
}

function getSubmissionMasterFailures_(payload) {
  const sh = openSheet_(getProp_('SHEET_NAME') || 'Mitra');
  if (sh.getLastRow() < 2) return [];
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(x => String(x).trim());
  const col = {};
  head.forEach((h, i) => { col[masterNorm_(h)] = i; });
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getDisplayValues();
  const failed = [];
  const mapJenis = masterMapForMitra_()['jenis vendor'];
  (payload.mitra || []).forEach(m => {
    const jenis = masterNorm_(m.tipe) === 'vendor' ? applyOne_(mapJenis, m.jenis) : '';
    const key = masterSubmissionKey_(m.nama, m.tipe, jenis, payload.lokasi, m.telp, m.mitraPageId);
    const parentIdCol = col[masterNorm_(MASTER_COL_PARENT_ID)];
    const matches = rows.filter(row => masterSubmissionKey_(row[col.nama], row[col.tipe], row[col['jenis vendor']], row[col.lokasi], row[col['no telp']], parentIdCol === undefined ? '' : row[parentIdCol]) === key);
    const status = matches.length ? String(matches[matches.length - 1][col[masterNorm_(MASTER_COL_SYNC)]] || '') : 'ERROR: Baris master tidak ditemukan';
    if (status !== 'OK') failed.push({ nama: String(m.nama || ''), error: status || 'Master belum tersinkron' });
  });
  return failed;
}

/**
 * Run from the Form Mitra menu after adding/changing rows in the Mitra tab.
 */
function syncMasterDataToNotion() {
  getProp_('NOTION_TOKEN', true);
  const sh = openSheet_(getProp_('SHEET_NAME') || 'Mitra');
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return 'Tab Mitra belum memiliki data.';

  let lastCol = sh.getLastColumn();
  let headers = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(x => String(x).trim());
  [MASTER_COL_PERSON_ID, MASTER_COL_PARENT_ID, MASTER_COL_ROLE_ID, MASTER_COL_SYNC].forEach(c => {
  const existing = headers.findIndex(
    h => String(h).trim().toLowerCase() === c.toLowerCase()
  );

  if (existing < 0) {
    lastCol++;
    sh.getRange(1, lastCol).setValue(c).setFontWeight('bold');
    headers.push(c);
  }
  });
  const col = {};
  headers.forEach((h, i) => { col[masterNorm_(h)] = i; });
  const required = ['nama', 'tipe', 'jenis vendor', 'lokasi', 'no telp'];
  required.forEach(k => { if (col[k] === undefined) throw new Error('Kolom wajib tidak ditemukan di tab Mitra: ' + k); });

  const values = sh.getRange(2, 1, lastRow - 1, headers.length).getDisplayValues();
  const syncStatusIndex = col[masterNorm_(MASTER_COL_SYNC)], personIdIndex = col[masterNorm_(MASTER_COL_PERSON_ID)], roleIdIndex = col[masterNorm_(MASTER_COL_ROLE_ID)], parentIdIndex = col[masterNorm_(MASTER_COL_PARENT_ID)];
  const pendingExists = values.some(row => String(row[syncStatusIndex] || '').trim() !== 'OK' || !String(row[personIdIndex] || '').trim() || !String(row[roleIdIndex] || '').trim());
  if (!pendingExists) return 'Tidak ada master Mitra yang menunggu sinkronisasi.';
  const roleData = masterGetRoleIndex_();
  const roleIndex = roleData.index;
  const mapJenis = roleData.maps['jenis vendor'];
  const existingPeople = masterExistingPersonIndex_();
  const groups = {};
  const rowMeta = [];
  let rolesCreated = 0, peopleCreated = 0, peopleUpdated = 0, skipped = 0, labelsNormalized = 0;
  const errors = [];

  values.forEach((row, i) => {
    const name = String(row[col.nama] || '').trim();
    const tipe = String(row[col.tipe] || '').trim();
    let jenis = String(row[col['jenis vendor']] || '').trim();
    if (masterNorm_(tipe) === 'vendor' && jenis) {
      const normalized = applyOne_(mapJenis, jenis);
      if (normalized !== jenis) {
        jenis = normalized;
        sh.getRange(i + 2, col['jenis vendor'] + 1).setValue(jenis);
        labelsNormalized++;
      }
    }
    const lokasi = String(row[col.lokasi] || '').trim();
    const phone = String(row[col['no telp']] || '').trim();
    const oldPersonId = String(row[col[masterNorm_(MASTER_COL_PERSON_ID)]] || '').trim();
    const oldRoleId = String(row[col[masterNorm_(MASTER_COL_ROLE_ID)]] || '').trim();
    const selectedParentId = String(row[parentIdIndex] || '').trim();
    const sheetRow = i + 2;
    const currentStatus = String(row[col[masterNorm_(MASTER_COL_SYNC)]] || '').trim();
    if (currentStatus === 'OK' && oldPersonId && oldRoleId) return;

    if (!name || !tipe) {
      rowMeta.push({ row: sheetRow, personId: oldPersonId, roleId: oldRoleId, status: 'SKIP: Nama/Tipe kosong' });
      skipped++;
      return;
    }
    if (masterNorm_(tipe) === 'vendor' && !jenis) {
      rowMeta.push({ row: sheetRow, personId: oldPersonId, roleId: oldRoleId, status: 'ERROR: Jenis Vendor kosong' });
      skipped++;
      return;
    }

    try {
      const key = masterRoleKey_(tipe, masterNorm_(tipe) === 'vendor' ? jenis : '', lokasi);
      let role = oldRoleId && roleData.byId[oldRoleId] &&
        roleData.byId[oldRoleId].tipe === tipe &&
        masterNorm_(roleData.byId[oldRoleId].jenis) === masterNorm_(masterNorm_(tipe) === 'vendor' ? jenis : '') &&
        (!roleData.byId[oldRoleId].lokasi || masterNorm_(roleData.byId[oldRoleId].lokasi) === masterNorm_(lokasi))
        ? roleData.byId[oldRoleId] : roleIndex[key];
      if (!role) {
        const title = masterRoleTitle_(tipe, jenis, lokasi, mapJenis);
        role = masterCreateRole_(title);
        role.tipe = tipe;
        role.jenis = masterNorm_(tipe) === 'vendor' ? jenis : '';
        role.lokasi = lokasi;
        role.key = key;
        roleIndex[key] = role;
        rolesCreated++;
        Utilities.sleep(350);
      }

      if (selectedParentId) {
        const selected = existingPeople.byId && existingPeople.byId[selectedParentId];
        if (!selected) {
          rowMeta.push({ row: sheetRow, personId: '', parentId: '', roleId: role.id, status: 'ERROR: Parent Mitra tidak ditemukan di Notion' });
          errors.push('Baris ' + sheetRow + ': Parent Mitra tidak ditemukan (' + name + ').');
          return;
        }
        let targetParentId = selected.parentId || selected.id;
        let parent = existingPeople.byId[targetParentId];
        // Jika pilihan masih halaman legacy di level atas, buat Parent baru dan jadikan legacy sebagai Child.
        if (!selected.parentId && !selected.subItemIds.length && selected.roleIds.length) {
          targetParentId = masterConvertLegacyToParent_(selected.id, existingPeople, phone);
          parent = existingPeople.byId[targetParentId];
          peopleCreated++;
          Utilities.sleep(350);
        }
        if (!parent) throw new Error('Parent Mitra hasil resolusi tidak ditemukan.');
        const children = Object.keys(existingPeople.byId || {}).map(id => existingPeople.byId[id]);
        const child = children.find(p => p.parentId === targetParentId && p.roleIds.indexOf(role.id) >= 0);
        if (child) {
          rowMeta.push({ row: sheetRow, personId: child.id, parentId: targetParentId, roleId: role.id, status: 'OK' });
          return;
        }
        const childId = masterCreatePerson_({ name: name, phone: phone, roleIds: [role.id], parentId: targetParentId });
        const childRec = { id: childId, name: name, phone: phone, roleIds: [role.id], parentId: targetParentId, subItemIds: [] };
        existingPeople.byId[childId] = childRec;
        const nameKey = masterNorm_(name);
        (existingPeople[nameKey] = existingPeople[nameKey] || []).push(childRec);
        parent.subItemIds.push(childId);
        rowMeta.push({ row: sheetRow, personId: childId, parentId: targetParentId, roleId: role.id, status: 'OK' });
        peopleCreated++;
        Utilities.sleep(350);
        return;
      }

      let personId = oldPersonId;
      if (!personId) {
        const matches = masterMatchPerson_(existingPeople, name, phone, role.id);
        if (matches.length === 1) personId = matches[0].id;
        else if (matches.length > 1) {
          rowMeta.push({ row: sheetRow, personId: '', roleId: role.id, status: 'ERROR: Nama + telepon cocok ke beberapa halaman Notion; perlu cek manual' });
          errors.push('Baris ' + sheetRow + ': identitas mitra ambigu (' + name + ').');
          return;
        }
      }

      const groupKey = personId ? 'id:' + personId : (phone ? 'new:' + masterNorm_(name) + '|' + masterDigits_(phone) : 'new:row:' + sheetRow);
      let priorRoles = [];
      if (personId) {
        Object.keys(existingPeople).filter(nm => nm !== 'byId').some(nm => {
          const found = (existingPeople[nm] || []).find(p => p.id === personId);
          if (found) {
            priorRoles = found.roleIds.slice();
            return true;
          }
          return false;
        });
      }

      const group = groups[groupKey] || (groups[groupKey] = { pageId: personId, name: name, phone: phone, roleIds: priorRoles, rows: [] });
      if (group.roleIds.indexOf(role.id) < 0) group.roleIds.push(role.id);
      if (!group.phone && phone) group.phone = phone;
      group.rows.push(sheetRow);
      rowMeta.push({ row: sheetRow, groupKey: groupKey, roleId: role.id, status: 'PENDING' });
    } catch (e) {
      rowMeta.push({ row: sheetRow, personId: oldPersonId, roleId: '', status: 'ERROR: ' + String(e.message).slice(0, 220) });
      errors.push('Baris ' + sheetRow + ': ' + e.message);
    }
  });

  Object.keys(groups).forEach(k => {
    const g = groups[k];
    try {
      let parentId = '';
      let person = g.pageId ? existingPeople.byId[g.pageId] : null;
      if (person) {
        if (person.parentId) parentId = person.parentId;
        else if (person.subItemIds.length || !person.roleIds.length) parentId = person.id;
        else parentId = masterConvertLegacyToParent_(person.id, existingPeople, g.phone);
      } else {
        parentId = masterCreateParentShell_(g.name, g.phone);
        const parentRec = { id: parentId, name: g.name, phone: g.phone, roleIds: [], parentId: '', subItemIds: [] };
        existingPeople.byId[parentId] = parentRec;
        (existingPeople[masterNorm_(g.name)] = existingPeople[masterNorm_(g.name)] || []).push(parentRec);
        peopleCreated++;
      }
      const parent = existingPeople.byId[parentId];
      g.rows.forEach(rn => {
        const meta = rowMeta.find(x => x.row === rn);
        if (!meta) return;
        let child = Object.keys(existingPeople.byId).map(id => existingPeople.byId[id])
          .find(p => p.parentId === parentId && p.roleIds.indexOf(meta.roleId) >= 0);
        if (!child) {
          const childId = masterCreatePerson_({ name: g.name, phone: g.phone, roleIds: [meta.roleId], parentId: parentId });
          child = { id: childId, name: g.name, phone: g.phone, roleIds: [meta.roleId], parentId: parentId, subItemIds: [] };
          existingPeople.byId[childId] = child;
          (existingPeople[masterNorm_(g.name)] = existingPeople[masterNorm_(g.name)] || []).push(child);
          parent.subItemIds.push(childId);
          peopleCreated++;
          Utilities.sleep(350);
        }
        meta.personId = child.id;
        meta.parentId = parentId;
        meta.status = 'OK';
      });
      if (g.pageId && person && person.id === parentId) peopleUpdated++;
    } catch (e) {
      g.rows.forEach(rn => {
        const m = rowMeta.find(x => x.row === rn);
        if (m) m.status = 'ERROR: ' + String(e.message).slice(0, 220);
      });
      errors.push(g.name + ': ' + e.message);
    }
  });

  const idPersonCol = col[masterNorm_(MASTER_COL_PERSON_ID)] + 1;
  const idRoleCol = col[masterNorm_(MASTER_COL_ROLE_ID)] + 1;
  const parentCol = parentIdIndex + 1;
  const statusCol = col[masterNorm_(MASTER_COL_SYNC)] + 1;

  rowMeta.forEach(m => {
    sh.getRange(m.row, idPersonCol).setValue(m.personId || '');
    sh.getRange(m.row, idRoleCol).setValue(m.roleId || '');
    if (m.parentId !== undefined) sh.getRange(m.row, parentCol).setValue(m.parentId || '');
    sh.getRange(m.row, statusCol).setValue(m.status || '');
  });

  clearCache();
  let out = 'Role baru: ' + rolesCreated +
    '\nMitra baru: ' + peopleCreated +
    '\nMitra diperbarui: ' + peopleUpdated +
    '\nBaris dilewati: ' + skipped +
    '\nLabel Jenis Vendor dinormalisasi: ' + labelsNormalized;
  if (errors.length) out += '\n\nPerlu dicek:\n- ' + errors.slice(0, 8).join('\n- ');
  out += '\n\nRelasi proyek tidak ditulis ke DB Personil; relasi proyek akan diisi langsung pada submission Uji RM. Cache form dibersihkan.';
  return out;
}

function syncMasterDataMenu() {
  const ui = SpreadsheetApp.getUi();
  try {
    ui.alert('Sync master data', syncMasterDataToNotion(), ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Sync master data gagal', e.message, ui.ButtonSet.OK);
  }
}
