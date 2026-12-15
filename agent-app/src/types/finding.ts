export type Severity = 'Critical' | 'High' | 'Medium' | 'Low';
export type FindingStatus = 'Open' | 'In Progress' | 'Patched';

export interface FindingItem extends Record<string, unknown> {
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

export interface CreateFindingInput {
  cve: string;
  assetName: string;
  severity: Severity;
  cvss?: number;
  owner?: string;
}
