import * as XLSX from 'xlsx';

/**
 * Extracts numeric years of experience from a descriptive Experience string.
 */
export function extractYears(experienceText) {
  if (!experienceText) return null;
  const match = String(experienceText).match(/~?\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?)/i);
  return match ? Number(match[1]) : null;
}

/**
 * Categorizes a job title for KPI cards and charts.
 */
export function getRoleCategory(jobTitle) {
  const title = String(jobTitle || '').toLowerCase();
  if (title.includes('co-founder') || title.includes('founder')) return 'Co-Founder';
  if (title.includes('director')) return 'Director';
  if (
    title.includes('head') ||
    title.includes('officer') ||
    title.includes('lead') ||
    title.includes('manager')
  ) {
    return 'Leadership';
  }
  return 'Team Member';
}

/**
 * Extracts a normalized primary city/region label from Address.
 */
export function extractCity(address) {
  const text = String(address || '').toLowerCase();
  if (text.includes('nashik')) return 'Nashik';
  if (text.includes('pune')) return 'Pune';
  if (text.includes('mumbai')) return 'Mumbai';
  if (text.includes('maharashtra')) return 'Maharashtra (Other)';
  if (!text.trim()) return 'Unspecified';
  return address.split(',')[0].trim();
}

/**
 * Parses an Excel ArrayBuffer and returns normalized contact rows.
 */
export function parseExcelBuffer(arrayBuffer) {
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const sheetName = workbook.SheetNames.includes('Contact Details')
    ? 'Contact Details'
    : workbook.SheetNames[0];

  if (!sheetName) return [];

  const worksheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

  return rawRows
    .map((row, index) => {
      const name = String(row['Name'] || '').trim();
      const phone = String(row['Phone Number'] || '').trim();
      const email = String(row['Email'] || '').trim();
      const company = String(row['Company'] || '').trim();
      const jobTitle = String(row['Job Title'] || '').trim();
      const experience = String(row['Experience'] || '').trim();
      const address = String(row['Address'] || '').trim();
      const notes = String(row['Notes'] || '').trim();

      return {
        id: index + 1,
        name,
        phone,
        email,
        company,
        jobTitle,
        experience,
        years: extractYears(experience),
        roleCategory: getRoleCategory(jobTitle),
        city: extractCity(address),
        address,
        notes,
      };
    })
    .filter((row) => row.name !== '');
}

/**
 * Exports filtered rows as a downloadable CSV file.
 */
export function exportRowsToCsv(rows, filename = 'datachamps-contacts-export.csv') {
  const headers = [
    'Name',
    'Phone Number',
    'Email',
    'Company',
    'Job Title',
    'Experience',
    'Address',
    'Notes',
  ];

  const escapeCell = (val) => {
    const str = String(val ?? '');
    if (str.includes('"') || str.includes(',') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) =>
      [r.name, r.phone, r.email, r.company, r.jobTitle, r.experience, r.address, r.notes]
        .map(escapeCell)
        .join(',')
    ),
  ];

  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
