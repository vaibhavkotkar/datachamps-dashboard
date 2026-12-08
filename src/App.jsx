import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  CartesianGrid,
} from 'recharts';
import {
  Users,
  Award,
  Mail,
  Upload,
  Search,
  RefreshCw,
  Download,
  Building2,
  MapPin,
  X,
  Copy,
  Check,
  ArrowUpDown,
  Filter,
  Sun,
  Moon,
} from 'lucide-react';
import { exportRowsToCsv, parseExcelBuffer } from './utils/parseExcel';

const EXPERIENCE_TIERS = [
  { id: 'all', label: 'All Tiers', match: (yrs) => yrs !== null },
  { id: '>=20', label: '≥ 20 yrs', match: (yrs) => yrs !== null && yrs >= 20 },
  { id: '15-20', label: '15 to <20 yrs', match: (yrs) => yrs !== null && yrs >= 15 && yrs < 20 },
  { id: '10-15', label: '10 to <15 yrs', match: (yrs) => yrs !== null && yrs >= 10 && yrs < 15 },
  { id: '5-10', label: '5 to <10 yrs', match: (yrs) => yrs !== null && yrs >= 5 && yrs < 10 },
  { id: '<5', label: '< 5 yrs', match: (yrs) => yrs !== null && yrs < 5 },
];

function getBadgeClass(roleCategory) {
  if (roleCategory === 'Co-Founder') return 'badge badge-cofounder';
  if (roleCategory === 'Director') return 'badge badge-director';
  if (roleCategory === 'Leadership') return 'badge badge-leadership';
  return 'badge badge-member';
}

function matchesSearchQuery(person, query) {
  if (!query) return true;
  return (
    person.name.toLowerCase().includes(query) ||
    person.jobTitle.toLowerCase().includes(query) ||
    person.experience.toLowerCase().includes(query) ||
    person.address.toLowerCase().includes(query) ||
    person.email.toLowerCase().includes(query) ||
    person.notes.toLowerCase().includes(query)
  );
}

export default function App() {
  const [contacts, setContacts] = useState([]);
  const [sourceLabel, setSourceLabel] = useState('Contact Details.xlsx');
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('datachamps_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('datachamps_theme', theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  // Cross-filtering & search state
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMember, setSelectedMember] = useState(null);
  const [roleFilter, setRoleFilter] = useState('All');
  const [cityFilter, setCityFilter] = useState('All');
  const [onlyWithContact, setOnlyWithContact] = useState(false);
  const [experienceTier, setExperienceTier] = useState('all');
  const [sortBy, setSortBy] = useState({ key: 'id', dir: 'asc' });

  const [selectedPerson, setSelectedPerson] = useState(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const fileInputRef = useRef(null);

  const loadWorkspaceExcel = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      let response;
      let label = 'Contact Details.xlsx (Bundled)';
      if (import.meta.env.DEV) {
        response = await fetch('/api/live-excel', { cache: 'no-store' });
        if (response.ok) {
          label = 'Contact Details.xlsx (Live Workspace)';
        }
      }
      if (!response || !response.ok) {
        response = await fetch(`${import.meta.env.BASE_URL}Contact Details.xlsx`, {
          cache: 'no-store',
        });
        label = 'Contact Details.xlsx (Bundled)';
      }
      if (!response.ok) {
        throw new Error('Could not find Contact Details.xlsx.');
      }
      const buffer = await response.arrayBuffer();
      const parsed = parseExcelBuffer(buffer);
      setContacts(parsed);
      setSourceLabel(label);
      setLastSyncedAt(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err.message || 'Failed to load Excel file.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspaceExcel();
  }, [loadWorkspaceExcel]);

  async function processUploadedFile(file) {
    if (!file) return;
    setError('');
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseExcelBuffer(buffer);
      if (parsed.length === 0) {
        setError('The uploaded workbook did not contain any rows with a Name column.');
        return;
      }
      setContacts(parsed);
      setSourceLabel(file.name);
      setLastSyncedAt(new Date().toLocaleTimeString());
      setSelectedPerson(null);
      clearAllFilters();
    } catch {
      setError('Could not read the uploaded file. Please select a valid .xlsx, .xls, or .csv file.');
    }
  }

  function handleFileInput(event) {
    const file = event.target.files?.[0];
    processUploadedFile(file);
    event.target.value = '';
  }

  function handleDrop(event) {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    processUploadedFile(file);
  }

  function clearAllFilters() {
    setSearchTerm('');
    setSelectedMember(null);
    setRoleFilter('All');
    setCityFilter('All');
    setOnlyWithContact(false);
    setExperienceTier('all');
  }

  const isExperienceFiltered = experienceTier !== 'all';

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    Boolean(selectedMember) ||
    roleFilter !== 'All' ||
    cityFilter !== 'All' ||
    onlyWithContact ||
    isExperienceFiltered;

  const activeExperienceTier = useMemo(
    () => EXPERIENCE_TIERS.find((tier) => tier.id === experienceTier) || EXPERIENCE_TIERS[0],
    [experienceTier]
  );

  const chartTheme = useMemo(() => {
    if (theme === 'light') {
      return {
        pieColors: ['#1f4e78', '#0d9488', '#d97706', '#64748b'],
        pieStroke: '#ffffff',
        pieSelectedStroke: '#0f172a',
        gridStroke: '#e2e8f0',
        axisLine: '#cbd5e1',
        axisTick: '#334155',
        axisLabel: '#475569',
        barPrimary: '#1f4e78',
        barSecondary: '#0d9488',
        barDimmed: '#cbd5e1',
        cursorFill: 'rgba(31, 78, 120, 0.08)',
        legendColor: '#334155',
        tooltip: {
          contentStyle: {
            backgroundColor: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: 10,
            color: '#0f172a',
            boxShadow: '0 8px 20px rgba(15, 23, 42, 0.12)',
          },
          labelStyle: { color: '#0f172a', fontWeight: 600 },
          itemStyle: { color: '#334155' },
        },
      };
    }
    return {
      pieColors: ['#38bdf8', '#2dd4bf', '#fbbf24', '#a78bfa'],
      pieStroke: '#0f172a',
      pieSelectedStroke: '#f8fafc',
      gridStroke: 'rgba(148, 163, 184, 0.14)',
      axisLine: '#334155',
      axisTick: '#e2e8f0',
      axisLabel: '#94a3b8',
      barPrimary: '#38bdf8',
      barSecondary: '#2dd4bf',
      barDimmed: '#334155',
      cursorFill: 'rgba(56, 189, 248, 0.08)',
      legendColor: '#cbd5e1',
      tooltip: {
        contentStyle: {
          backgroundColor: '#0f172a',
          border: '1px solid #334155',
          borderRadius: 10,
          color: '#f8fafc',
          boxShadow: '0 10px 25px rgba(0, 0, 0, 0.45)',
        },
        labelStyle: { color: '#f8fafc', fontWeight: 600 },
        itemStyle: { color: '#e2e8f0' },
      },
    };
  }, [theme]);

  const memberNames = useMemo(
    () => Array.from(new Set(contacts.map((c) => c.name))).sort((a, b) => a.localeCompare(b)),
    [contacts]
  );

  const roleCategories = useMemo(
    () => ['All', ...Array.from(new Set(contacts.map((c) => c.roleCategory)))],
    [contacts]
  );

  const cities = useMemo(
    () => ['All', ...Array.from(new Set(contacts.map((c) => c.city)))],
    [contacts]
  );

  const normalizedQuery = searchTerm.trim().toLowerCase();

  // Fully filtered dataset (used by KPIs and Directory table)
  const filteredContacts = useMemo(() => {
    return contacts.filter((person) => {
      if (selectedMember && person.name !== selectedMember) return false;
      if (roleFilter !== 'All' && person.roleCategory !== roleFilter) return false;
      if (cityFilter !== 'All' && person.city !== cityFilter) return false;
      if (onlyWithContact && !(person.email || person.phone)) return false;
      if (isExperienceFiltered && !activeExperienceTier.match(person.years)) return false;
      return matchesSearchQuery(person, normalizedQuery);
    });
  }, [
    contacts,
    selectedMember,
    roleFilter,
    cityFilter,
    onlyWithContact,
    isExperienceFiltered,
    activeExperienceTier,
    normalizedQuery,
  ]);

  const filteredAndSortedContacts = useMemo(() => {
    const sorted = [...filteredContacts].sort((a, b) => {
      const dir = sortBy.dir === 'asc' ? 1 : -1;
      if (sortBy.key === 'years') {
        const av = a.years ?? -1;
        const bv = b.years ?? -1;
        return (av - bv) * dir;
      }
      if (sortBy.key === 'name' || sortBy.key === 'jobTitle' || sortBy.key === 'roleCategory') {
        return a[sortBy.key].localeCompare(b[sortBy.key]) * dir;
      }
      return (a.id - b.id) * dir;
    });

    return sorted;
  }, [filteredContacts, sortBy]);

  function toggleSort(key) {
    setSortBy((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'years' ? 'desc' : 'asc' }
    );
  }

  // KPI metrics reflect the currently filtered selection!
  const metrics = useMemo(() => {
    const total = filteredContacts.length;
    const leaders = filteredContacts.filter(
      (c) => c.roleCategory === 'Co-Founder' || c.roleCategory === 'Director'
    ).length;
    const withContact = filteredContacts.filter((c) => c.email || c.phone).length;
    const completenessPct = total > 0 ? Math.round((withContact / total) * 100) : 0;
    const experienceTierCount = filteredContacts.filter((c) =>
      activeExperienceTier.match(c.years)
    ).length;
    return {
      total,
      leaders,
      withContact,
      completenessPct,
      experienceTierCount,
    };
  }, [filteredContacts, activeExperienceTier]);

  // Chart 1: Experience by Member (respects Role, City, Contact, Experience Tier, Search filters; keeps all matching bars visible so user can switch/deselect member!)
  const experienceChartData = useMemo(() => {
    return contacts
      .filter((person) => {
        if (person.years === null) return false;
        if (roleFilter !== 'All' && person.roleCategory !== roleFilter) return false;
        if (cityFilter !== 'All' && person.city !== cityFilter) return false;
        if (onlyWithContact && !(person.email || person.phone)) return false;
        if (isExperienceFiltered && !activeExperienceTier.match(person.years)) return false;
        return matchesSearchQuery(person, normalizedQuery);
      })
      .sort((a, b) => b.years - a.years)
      .map((c) => ({
        name: c.name,
        years: c.years,
        jobTitle: c.jobTitle,
        city: c.city,
        roleCategory: c.roleCategory,
      }));
  }, [
    contacts,
    roleFilter,
    cityFilter,
    onlyWithContact,
    isExperienceFiltered,
    activeExperienceTier,
    normalizedQuery,
  ]);

  // Chart 2: Role Level Composition (respects Member, City, Contact, Experience Tier, Search filters)
  const roleChartData = useMemo(() => {
    const counts = {};
    contacts
      .filter((person) => {
        if (selectedMember && person.name !== selectedMember) return false;
        if (cityFilter !== 'All' && person.city !== cityFilter) return false;
        if (onlyWithContact && !(person.email || person.phone)) return false;
        if (isExperienceFiltered && !activeExperienceTier.match(person.years)) return false;
        return matchesSearchQuery(person, normalizedQuery);
      })
      .forEach((c) => {
        counts[c.roleCategory] = (counts[c.roleCategory] || 0) + 1;
      });
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [
    contacts,
    selectedMember,
    cityFilter,
    onlyWithContact,
    isExperienceFiltered,
    activeExperienceTier,
    normalizedQuery,
  ]);

  // Chart 3: Geographic Distribution (respects Member, Role, Contact, Experience Tier, Search filters)
  const cityChartData = useMemo(() => {
    const counts = {};
    contacts
      .filter((person) => {
        if (selectedMember && person.name !== selectedMember) return false;
        if (roleFilter !== 'All' && person.roleCategory !== roleFilter) return false;
        if (onlyWithContact && !(person.email || person.phone)) return false;
        if (isExperienceFiltered && !activeExperienceTier.match(person.years)) return false;
        return matchesSearchQuery(person, normalizedQuery);
      })
      .forEach((c) => {
        counts[c.city] = (counts[c.city] || 0) + 1;
      });
    return Object.entries(counts)
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count);
  }, [
    contacts,
    selectedMember,
    roleFilter,
    onlyWithContact,
    isExperienceFiltered,
    activeExperienceTier,
    normalizedQuery,
  ]);

  function handleMemberBarClick(barData) {
    const clickedName = barData?.payload?.name ?? barData?.name;
    if (!clickedName) return;
    setSelectedMember((prev) => (prev === clickedName ? null : clickedName));
  }

  function handleRoleSliceClick(sliceData) {
    const clickedRole = sliceData?.name ?? sliceData?.payload?.name;
    if (!clickedRole) return;
    setRoleFilter((prev) => (prev === clickedRole ? 'All' : clickedRole));
  }

  function handleCityBarClick(barData) {
    const clickedCity = barData?.payload?.city ?? barData?.city;
    if (!clickedCity) return;
    setCityFilter((prev) => (prev === clickedCity ? 'All' : clickedCity));
  }

  function handleCopyEmail(email) {
    if (!email) return;
    navigator.clipboard?.writeText(email);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 1800);
  }

  return (
    <div
      className="app-shell"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-icon">
              <Building2 size={22} />
            </div>
            <div>
              <h1>Datachamps Executive &amp; Team Dashboard</h1>
              <p>Interactive cross-filtering across roles, locations &amp; experience</p>
            </div>
          </div>

          <div className="topbar-actions">
            <div className="theme-toggle" role="group" aria-label="Dashboard theme">
              <button
                type="button"
                className={`theme-btn ${theme === 'dark' ? 'active' : ''}`}
                onClick={() => setTheme('dark')}
                title="Switch to Dark Theme"
              >
                <Moon size={14} />
                Dark
              </button>
              <button
                type="button"
                className={`theme-btn ${theme === 'light' ? 'active' : ''}`}
                onClick={() => setTheme('light')}
                title="Switch to Bright Theme"
              >
                <Sun size={14} />
                Bright
              </button>
            </div>

            <button
              type="button"
              className="btn btn-ghost"
              onClick={loadWorkspaceExcel}
              disabled={loading}
              title="Reload directly from Contact Details.xlsx"
            >
              <RefreshCw size={15} />
              Refresh from Excel
            </button>

            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => exportRowsToCsv(filteredAndSortedContacts)}
              disabled={filteredAndSortedContacts.length === 0}
            >
              <Download size={15} />
              Export CSV
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileInput}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} />
              Upload Excel
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        <div className="tabs">
          <div className="tab-group">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              Overview
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'directory' ? 'active' : ''}`}
              onClick={() => setActiveTab('directory')}
            >
              Directory ({filteredAndSortedContacts.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'analytics' ? 'active' : ''}`}
              onClick={() => setActiveTab('analytics')}
            >
              Analytics
            </button>
          </div>

          <div className="sync-meta">
            <span className="dot-live" />
            <span>
              Source: <strong>{sourceLabel}</strong>
              {lastSyncedAt ? ` · Synced ${lastSyncedAt}` : ''}
            </span>
          </div>
        </div>

        <section className="card" style={{ marginBottom: 16, padding: '14px 16px' }}>
          <div className="controls" style={{ marginBottom: 0 }}>
            <div className="search-box">
              <Search size={16} />
              <input
                type="text"
                placeholder="Search by name, job title, experience, email, location, or notes..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>

            <select
              className="filter-select"
              aria-label="Filter by member"
              value={selectedMember ?? 'All'}
              onChange={(e) =>
                setSelectedMember(e.target.value === 'All' ? null : e.target.value)
              }
            >
              <option value="All">All Members</option>
              {memberNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <select
              className="filter-select"
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              {roleCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Roles' : cat}
                </option>
              ))}
            </select>

            <select
              className="filter-select"
              aria-label="Filter by location"
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
            >
              {cities.map((city) => (
                <option key={city} value={city}>
                  {city === 'All' ? 'All Locations' : city}
                </option>
              ))}
            </select>
          </div>
        </section>

        {hasActiveFilters ? (
          <div className="active-filters-bar">
            <Filter size={15} />
            <strong>Active Cross-Filters:</strong>

            {selectedMember && (
              <button
                type="button"
                className="filter-chip"
                onClick={() => setSelectedMember(null)}
              >
                Member: {selectedMember} <X size={12} />
              </button>
            )}

            {roleFilter !== 'All' && (
              <button
                type="button"
                className="filter-chip"
                onClick={() => setRoleFilter('All')}
              >
                Role: {roleFilter} <X size={12} />
              </button>
            )}

            {cityFilter !== 'All' && (
              <button
                type="button"
                className="filter-chip"
                onClick={() => setCityFilter('All')}
              >
                Location: {cityFilter} <X size={12} />
              </button>
            )}

            {onlyWithContact && (
              <button
                type="button"
                className="filter-chip"
                onClick={() => setOnlyWithContact(false)}
              >
                Has Email/Phone <X size={12} />
              </button>
            )}

            {isExperienceFiltered && (
              <button
                type="button"
                className="filter-chip"
                onClick={() => setExperienceTier('all')}
              >
                Experience: {activeExperienceTier.label} <X size={12} />
              </button>
            )}

            {searchTerm.trim() && (
              <button
                type="button"
                className="filter-chip"
                onClick={() => setSearchTerm('')}
              >
                Search: &ldquo;{searchTerm.trim()}&rdquo; <X size={12} />
              </button>
            )}

            <button type="button" className="clear-all-btn" onClick={clearAllFilters}>
              Clear All Filters
            </button>
          </div>
        ) : (
          <div className="dropzone-hint">
            <span>
              <strong>Interactive Cross-Filtering:</strong> Click any bar or chart slice below to
              filter all other visuals, KPIs, and the directory. Click again to clear.
            </span>
            <span>Click any table row to inspect full profile details.</span>
          </div>
        )}

        {error && <div className="status-banner">{error}</div>}

        <section className="kpi-grid">
          <div
            className="kpi-card clickable"
            onClick={clearAllFilters}
            title="Click to reset filters and view all employees"
          >
            <div className="kpi-top">
              <span>Total Employees</span>
              <div className="kpi-icon">
                <Users size={16} />
              </div>
            </div>
            <div className="kpi-value">
              {metrics.total}
              {hasActiveFilters ? (
                <span className="muted" style={{ fontSize: '1rem', fontWeight: 500 }}>
                  {' '}
                  / {contacts.length}
                </span>
              ) : null}
            </div>
            <div className="kpi-sub">
              {hasActiveFilters ? 'Click card to reset filters' : 'Active employees loaded'}
            </div>
          </div>

          <div
            className={`kpi-card clickable ${roleFilter === 'Co-Founder' ? 'selected' : ''}`}
            onClick={() =>
              setRoleFilter((prev) => (prev === 'Co-Founder' ? 'All' : 'Co-Founder'))
            }
            title="Click to filter by Co-Founders"
          >
            <div className="kpi-top">
              <span>Co-Founders &amp; Directors</span>
              <div className="kpi-icon">
                <Award size={16} />
              </div>
            </div>
            <div className="kpi-value">{metrics.leaders}</div>
            <div className="kpi-sub">Click to filter Co-Founders</div>
          </div>

          <div
            className={`kpi-card ${isExperienceFiltered ? 'clickable selected' : ''}`}
            onClick={() => {
              if (isExperienceFiltered) setExperienceTier('all');
            }}
            title={
              isExperienceFiltered
                ? 'Click card to clear experience tier filter'
                : 'Select an experience bracket to cross-filter all visuals'
            }
          >
            <div className="kpi-top">
              <span>Highest Experience Count</span>
              <select
                className="kpi-card-select"
                aria-label="Filter experience bracket"
                value={experienceTier}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setExperienceTier(e.target.value)}
              >
                {EXPERIENCE_TIERS.map((tier) => (
                  <option key={tier.id} value={tier.id}>
                    {tier.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="kpi-value">{metrics.experienceTierCount}</div>
            <div className="kpi-sub">
              {isExperienceFiltered
                ? `Cross-filtering all visuals · ${activeExperienceTier.label}`
                : 'Select bracket to cross-filter'}
            </div>
          </div>

          <div
            className={`kpi-card clickable ${onlyWithContact ? 'selected' : ''}`}
            onClick={() => setOnlyWithContact((prev) => !prev)}
            title="Click to toggle filter for contacts with email or phone"
          >
            <div className="kpi-top">
              <span>Direct Contact Coverage</span>
              <div className="kpi-icon">
                <Mail size={16} />
              </div>
            </div>
            <div className="kpi-value">{metrics.completenessPct}%</div>
            <div className="kpi-sub">
              {metrics.withContact} of {metrics.total} have email/phone
            </div>
          </div>
        </section>

        {(activeTab === 'overview' || activeTab === 'analytics') && (
          <section className="charts-grid">
            <div className="card">
              <div className="card-header">
                <h2>Years of Experience by Member</h2>
                <span className="chart-hint">Click bar to filter</span>
              </div>
              <div style={{ width: '100%', height: Math.max(360, experienceChartData.length * 34) }}>
                <ResponsiveContainer>
                  <BarChart
                    data={experienceChartData}
                    layout="vertical"
                    margin={{ top: 6, right: 24, left: 6, bottom: 6 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      horizontal={false}
                      stroke={chartTheme.gridStroke}
                    />
                    <XAxis
                      type="number"
                      unit=" yr"
                      tick={{ fontSize: 12, fill: chartTheme.axisLabel }}
                      axisLine={{ stroke: chartTheme.axisLine }}
                      tickLine={{ stroke: chartTheme.axisLine }}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={175}
                      interval={0}
                      tick={{ fontSize: 12, fill: chartTheme.axisTick }}
                      axisLine={{ stroke: chartTheme.axisLine }}
                      tickLine={false}
                    />
                    <Tooltip
                      {...chartTheme.tooltip}
                      cursor={{ fill: chartTheme.cursorFill }}
                      formatter={(value, _name, item) => [
                        `${value} years`,
                        item?.payload?.jobTitle || 'Experience',
                      ]}
                    />
                    <Bar
                      dataKey="years"
                      radius={[0, 6, 6, 0]}
                      barSize={18}
                      cursor="pointer"
                      onClick={handleMemberBarClick}
                    >
                      {experienceChartData.map((entry) => {
                        const isDimmed = selectedMember && selectedMember !== entry.name;
                        return (
                          <Cell
                            key={entry.name}
                            fill={isDimmed ? chartTheme.barDimmed : chartTheme.barPrimary}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h2>Team Composition by Role Level</h2>
                <span className="chart-hint">Click slice to filter</span>
              </div>
              <div style={{ width: '100%', height: 340 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie
                      data={roleChartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="46%"
                      innerRadius={60}
                      outerRadius={98}
                      paddingAngle={3}
                      cursor="pointer"
                      onClick={handleRoleSliceClick}
                    >
                      {roleChartData.map((entry, idx) => {
                        const isDimmed = roleFilter !== 'All' && roleFilter !== entry.name;
                        return (
                          <Cell
                            key={entry.name}
                            fill={chartTheme.pieColors[idx % chartTheme.pieColors.length]}
                            fillOpacity={isDimmed ? 0.28 : 1}
                            stroke={
                              roleFilter === entry.name
                                ? chartTheme.pieSelectedStroke
                                : chartTheme.pieStroke
                            }
                            strokeWidth={roleFilter === entry.name ? 2 : 1.5}
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip {...chartTheme.tooltip} />
                    <Legend
                      onClick={(entry) => {
                        if (entry?.value) handleRoleSliceClick({ name: entry.value });
                      }}
                      wrapperStyle={{ cursor: 'pointer', color: chartTheme.legendColor, fontSize: 12 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h2>Geographic Distribution</h2>
                <span className="chart-hint">Click bar to filter</span>
              </div>
              <div style={{ width: '100%', height: 340 }}>
                <ResponsiveContainer>
                  <BarChart
                    data={cityChartData}
                    margin={{ top: 10, right: 20, left: 0, bottom: 16 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={chartTheme.gridStroke}
                    />
                    <XAxis
                      dataKey="city"
                      interval={0}
                      tick={{ fontSize: 12, fill: chartTheme.axisTick }}
                      axisLine={{ stroke: chartTheme.axisLine }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12, fill: chartTheme.axisLabel }}
                      axisLine={{ stroke: chartTheme.axisLine }}
                      tickLine={{ stroke: chartTheme.axisLine }}
                    />
                    <Tooltip
                      {...chartTheme.tooltip}
                      cursor={{ fill: chartTheme.cursorFill }}
                    />
                    <Bar
                      dataKey="count"
                      name="People"
                      radius={[6, 6, 0, 0]}
                      cursor="pointer"
                      onClick={handleCityBarClick}
                    >
                      {cityChartData.map((entry) => {
                        const isDimmed = cityFilter !== 'All' && cityFilter !== entry.city;
                        return (
                          <Cell
                            key={entry.city}
                            fill={isDimmed ? chartTheme.barDimmed : chartTheme.barSecondary}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>
        )}

        {(activeTab === 'overview' || activeTab === 'directory') && (
          <section className="card">
            <div className="card-header">
              <h2>Employee &amp; Contact Directory</h2>
              <span className="muted" style={{ fontSize: '0.84rem' }}>
                Showing {filteredAndSortedContacts.length} of {contacts.length}
              </span>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th className="sortable" onClick={() => toggleSort('name')}>
                      Name <ArrowUpDown size={12} style={{ verticalAlign: 'middle' }} />
                    </th>
                    <th className="sortable" onClick={() => toggleSort('roleCategory')}>
                      Level <ArrowUpDown size={12} style={{ verticalAlign: 'middle' }} />
                    </th>
                    <th className="sortable" onClick={() => toggleSort('jobTitle')}>
                      Job Title <ArrowUpDown size={12} style={{ verticalAlign: 'middle' }} />
                    </th>
                    <th className="sortable" onClick={() => toggleSort('years')}>
                      Experience <ArrowUpDown size={12} style={{ verticalAlign: 'middle' }} />
                    </th>
                    <th>Email</th>
                    <th>Phone</th>
                    <th>Location</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="muted">
                        Loading Contact Details.xlsx...
                      </td>
                    </tr>
                  ) : filteredAndSortedContacts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="muted">
                        No matching contacts found. Try clearing one of the active filters.
                      </td>
                    </tr>
                  ) : (
                    filteredAndSortedContacts.map((person) => (
                      <tr
                        key={person.id}
                        className={selectedMember === person.name ? 'row-selected' : ''}
                        onClick={() => setSelectedPerson(person)}
                      >
                        <td>
                          <strong>{person.name}</strong>
                        </td>
                        <td>
                          <span className={getBadgeClass(person.roleCategory)}>
                            {person.roleCategory}
                          </span>
                        </td>
                        <td>{person.jobTitle || <span className="muted">—</span>}</td>
                        <td>{person.experience || <span className="muted">—</span>}</td>
                        <td>{person.email || <span className="muted">—</span>}</td>
                        <td>{person.phone || <span className="muted">—</span>}</td>
                        <td>{person.city}</td>
                        <td>{person.notes || <span className="muted">—</span>}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {selectedPerson && (
        <div className="drawer-backdrop" onClick={() => setSelectedPerson(null)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <h3>{selectedPerson.name}</h3>
                <span className={getBadgeClass(selectedPerson.roleCategory)}>
                  {selectedPerson.roleCategory}
                </span>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setSelectedPerson(null)}
                aria-label="Close details"
              >
                <X size={16} />
              </button>
            </div>

            <div className="detail-item">
              <span className="detail-label">Company</span>
              <span className="detail-value">{selectedPerson.company || '—'}</span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Job Title</span>
              <span className="detail-value">{selectedPerson.jobTitle || '—'}</span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Experience</span>
              <span className="detail-value">{selectedPerson.experience || '—'}</span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Email</span>
              {selectedPerson.email ? (
                <div className="email-row">
                  <a href={`mailto:${selectedPerson.email}`}>{selectedPerson.email}</a>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                    onClick={() => handleCopyEmail(selectedPerson.email)}
                  >
                    {copiedEmail ? <Check size={13} /> : <Copy size={13} />}
                    {copiedEmail ? 'Copied' : 'Copy'}
                  </button>
                </div>
              ) : (
                <span className="muted">Not provided</span>
              )}
            </div>

            <div className="detail-item">
              <span className="detail-label">Phone Number</span>
              <span className="detail-value">
                {selectedPerson.phone || <span className="muted">Not provided</span>}
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Address</span>
              <span className="detail-value">
                <MapPin size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                {selectedPerson.address || '—'}
              </span>
            </div>

            <div className="detail-item">
              <span className="detail-label">Notes &amp; Credentials</span>
              <span className="detail-value">{selectedPerson.notes || '—'}</span>
            </div>

            <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid rgba(148, 163, 184, 0.16)' }}>
              <button
                type="button"
                className="btn btn-outline"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => {
                  setSelectedMember((prev) =>
                    prev === selectedPerson.name ? null : selectedPerson.name
                  );
                  setSelectedPerson(null);
                }}
              >
                <Filter size={14} />
                {selectedMember === selectedPerson.name
                  ? 'Clear Member Filter'
                  : 'Filter Dashboard to This Person'}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
