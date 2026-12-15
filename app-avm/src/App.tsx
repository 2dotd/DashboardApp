import React, { useMemo, useState } from 'react';
import { HostBridge, remoteMeta, type HostContext } from './HostBridge';
import './App.css';
import './HostBridge.css';

type Severity = 'Critical' | 'High' | 'Medium' | 'Low';
type FindingStatus = 'Open' | 'In Progress' | 'Patched';

interface VulnerabilityItem {
  id: string;
  cve: string;
  assetName: string;
  assetType: string;
  ipOrHost: string;
  severity: Severity;
  cvss: number;
  status: FindingStatus;
  owner: string;
  detectedAt: string;
}

const INITIAL_FINDINGS: VulnerabilityItem[] = [
  {
    id: 'AVM-101',
    cve: 'CVE-2024-45337',
    assetName: 'auth-gateway-prod',
    assetType: 'Kubernetes Pod',
    ipOrHost: '10.24.18.42',
    severity: 'Critical',
    cvss: 9.8,
    status: 'Open',
    owner: 'Platform Sec',
    detectedAt: '2025-02-14',
  },
  {
    id: 'AVM-102',
    cve: 'CVE-2024-6387',
    assetName: 'bastion-eu-west-01',
    assetType: 'Linux VM',
    ipOrHost: '172.16.4.11',
    severity: 'Critical',
    cvss: 9.1,
    status: 'In Progress',
    owner: 'Infra Core',
    detectedAt: '2025-02-12',
  },
  {
    id: 'AVM-103',
    cve: 'CVE-2024-38816',
    assetName: 'billing-api-svc',
    assetType: 'Container Image',
    ipOrHost: '10.24.21.9',
    severity: 'High',
    cvss: 8.2,
    status: 'Open',
    owner: 'Payments Team',
    detectedAt: '2025-02-15',
  },
  {
    id: 'AVM-104',
    cve: 'CVE-2024-21626',
    assetName: 'worker-node-07',
    assetType: 'Container Runtime',
    ipOrHost: '10.24.0.107',
    severity: 'High',
    cvss: 7.9,
    status: 'Patched',
    owner: 'SRE',
    detectedAt: '2025-02-10',
  },
  {
    id: 'AVM-105',
    cve: 'CVE-2024-47081',
    assetName: 'analytics-etl-02',
    assetType: 'Python Service',
    ipOrHost: '10.28.5.19',
    severity: 'Medium',
    cvss: 5.9,
    status: 'Open',
    owner: 'Data Eng',
    detectedAt: '2025-02-16',
  },
  {
    id: 'AVM-106',
    cve: 'CVE-2023-44487',
    assetName: 'edge-ingress-proxy',
    assetType: 'NGINX Ingress',
    ipOrHost: '203.0.113.24',
    severity: 'Medium',
    cvss: 6.5,
    status: 'Patched',
    owner: 'Edge Network',
    detectedAt: '2025-02-08',
  },
  {
    id: 'AVM-107',
    cve: 'CVE-2024-35195',
    assetName: 'internal-docs-portal',
    assetType: 'Web App',
    ipOrHost: '10.30.12.5',
    severity: 'Low',
    cvss: 3.7,
    status: 'In Progress',
    owner: 'DevEx',
    detectedAt: '2025-02-11',
  },
];

const SEVERITY_CLASS: Record<Severity, string> = {
  Critical: 'avm-pill--critical',
  High: 'avm-pill--high',
  Medium: 'avm-pill--medium',
  Low: 'avm-pill--low',
};

const STATUS_CLASS: Record<FindingStatus, string> = {
  Open: 'avm-status--open',
  'In Progress': 'avm-status--in-progress',
  Patched: 'avm-status--patched',
};

const NEXT_STATUS: Record<FindingStatus, FindingStatus> = {
  Open: 'In Progress',
  'In Progress': 'Patched',
  Patched: 'Open',
};

export const App: React.FC<{ host?: HostContext }> = ({ host }) => {
  const [findings, setFindings] = useState<VulnerabilityItem[]>(INITIAL_FINDINGS);
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | Severity>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FindingStatus>('ALL');

  const isInsideHost = Boolean(host);

  const filteredFindings = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return findings.filter((item) => {
      if (severityFilter !== 'ALL' && item.severity !== severityFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && item.status !== statusFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        item.cve.toLowerCase().includes(query) ||
        item.assetName.toLowerCase().includes(query) ||
        item.assetType.toLowerCase().includes(query) ||
        item.ipOrHost.toLowerCase().includes(query) ||
        item.owner.toLowerCase().includes(query)
      );
    });
  }, [findings, searchQuery, severityFilter, statusFilter]);

  const metrics = useMemo(() => {
    const uniqueAssets = new Set(findings.map((f) => f.assetName)).size;
    const criticalOpen = findings.filter(
      (f) => f.severity === 'Critical' && f.status !== 'Patched',
    ).length;
    const openOrActive = findings.filter((f) => f.status !== 'Patched').length;
    const patchedCount = findings.filter((f) => f.status === 'Patched').length;
    const patchRate = findings.length
      ? Math.round((patchedCount / findings.length) * 100)
      : 0;

    return {
      uniqueAssets,
      criticalOpen,
      openOrActive,
      patchRate,
    };
  }, [findings]);

  const handleCycleStatus = (id: string) => {
    const target = findings.find((f) => f.id === id);
    if (target && NEXT_STATUS[target.status] === 'Patched') {
      // Giao tiếp ngược lại Host: hiện toast trên Dashboard
      host?.notify(`[AVM] ${target.cve} trên ${target.assetName} đã được vá`, 'success');
    }
    setFindings((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: NEXT_STATUS[item.status] } : item,
      ),
    );
  };

  return (
    <section className="avm-root" aria-label="Asset and Vulnerability Management">
      <HostBridge host={host} accent={remoteMeta.color} />
      <header className="avm-header">
        <div className="avm-title-wrap">
          <div className="avm-icon">AVM</div>
          <div>
            <h1 className="avm-title">Asset &amp; Vulnerability Management</h1>
            <p className="avm-subtitle">
              Real-time inventory exposure, CVE triage, and remediation tracking
            </p>
          </div>
        </div>

        <div className="avm-badges">
          <span className="avm-remote-badge">
            <span className="avm-remote-dot" />
            <span>
              {isInsideHost ? 'Running inside Host as Remote' : 'Remote Module'}{' '}
              <code className="avm-code">{remoteMeta.name}</code> v{remoteMeta.version}
            </span>
          </span>
        </div>
      </header>

      <div className="avm-metrics">
        <div className="avm-metric-card">
          <span className="avm-metric-label">Monitored Assets</span>
          <span className="avm-metric-value">{metrics.uniqueAssets}</span>
          <span className="avm-metric-hint">Across prod &amp; edge clusters</span>
        </div>
        <div className="avm-metric-card">
          <span className="avm-metric-label">Open Critical CVEs</span>
          <span className="avm-metric-value avm-metric-value--critical">
            {metrics.criticalOpen}
          </span>
          <span className="avm-metric-hint">Immediate SLA (&lt; 24h)</span>
        </div>
        <div className="avm-metric-card">
          <span className="avm-metric-label">Active Findings</span>
          <span className="avm-metric-value avm-metric-value--warning">
            {metrics.openOrActive}
          </span>
          <span className="avm-metric-hint">Open or in remediation</span>
        </div>
        <div className="avm-metric-card">
          <span className="avm-metric-label">Patch Coverage</span>
          <span className="avm-metric-value avm-metric-value--success">
            {metrics.patchRate}%
          </span>
          <span className="avm-metric-hint">Verified remediations</span>
        </div>
      </div>

      <div className="avm-panel">
        <div className="avm-toolbar">
          <div className="avm-search-group">
            <input
              type="search"
              className="avm-input"
              placeholder="Search CVE, asset, IP, or owner..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search vulnerabilities"
            />
            <select
              className="avm-select"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'ALL' | Severity)}
              aria-label="Filter by severity"
            >
              <option value="ALL">All Severities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
            <select
              className="avm-select"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | FindingStatus)
              }
              aria-label="Filter by status"
            >
              <option value="ALL">All Statuses</option>
              <option value="Open">Open</option>
              <option value="In Progress">In Progress</option>
              <option value="Patched">Patched</option>
            </select>
          </div>
          <span className="avm-toolbar-meta">
            Showing {filteredFindings.length} of {findings.length} findings
          </span>
        </div>

        <div className="avm-table-wrap">
          {filteredFindings.length === 0 ? (
            <div className="avm-empty">
              No vulnerabilities match the current search or filter criteria.
            </div>
          ) : (
            <table className="avm-table">
              <thead>
                <tr>
                  <th>ID / CVE</th>
                  <th>Asset</th>
                  <th>Severity</th>
                  <th>CVSS</th>
                  <th>Owner</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredFindings.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="avm-asset-name">{item.cve}</div>
                      <div className="avm-asset-meta">
                        {item.id} · {item.detectedAt}
                      </div>
                    </td>
                    <td>
                      <div className="avm-asset-name">{item.assetName}</div>
                      <div className="avm-asset-meta">
                        {item.assetType} · {item.ipOrHost}
                      </div>
                    </td>
                    <td>
                      <span className={`avm-pill ${SEVERITY_CLASS[item.severity]}`}>
                        {item.severity}
                      </span>
                    </td>
                    <td>
                      <code className="avm-code">{item.cvss.toFixed(1)}</code>
                    </td>
                    <td>{item.owner}</td>
                    <td>
                      <span className={`avm-status ${STATUS_CLASS[item.status]}`}>
                        ● {item.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="avm-action-btn"
                        onClick={() => handleCycleStatus(item.id)}
                      >
                        Set {NEXT_STATUS[item.status]}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
};

export default App;
