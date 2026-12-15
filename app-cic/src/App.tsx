import React, { useMemo, useState } from 'react';
import { HostBridge, remoteMeta, type HostContext } from './HostBridge';
import './App.css';
import './HostBridge.css';

type Channel = 'Chat' | 'Email' | 'Voice' | 'Social';
type Priority = 'Urgent' | 'High' | 'Normal';
type ConversationStatus = 'Waiting' | 'Active' | 'Resolved';
type Sentiment = 'Positive' | 'Neutral' | 'Negative';

interface ConversationItem {
  id: string;
  customer: string;
  accountTier: string;
  channel: Channel;
  topic: string;
  agent: string;
  waitMinutes: number;
  priority: Priority;
  sentiment: Sentiment;
  status: ConversationStatus;
}

const INITIAL_CONVERSATIONS: ConversationItem[] = [
  {
    id: 'CIC-2041',
    customer: 'Linh Tran',
    accountTier: 'Enterprise',
    channel: 'Voice',
    topic: 'Billing discrepancy on February invoice',
    agent: 'Minh Pham',
    waitMinutes: 2,
    priority: 'Urgent',
    sentiment: 'Negative',
    status: 'Active',
  },
  {
    id: 'CIC-2042',
    customer: 'Daniel Okafor',
    accountTier: 'Business',
    channel: 'Chat',
    topic: 'SSO login loop after password reset',
    agent: 'Unassigned',
    waitMinutes: 11,
    priority: 'High',
    sentiment: 'Negative',
    status: 'Waiting',
  },
  {
    id: 'CIC-2043',
    customer: 'Sofia Almeida',
    accountTier: 'Enterprise',
    channel: 'Email',
    topic: 'Request to enable audit log export',
    agent: 'Hoa Nguyen',
    waitMinutes: 24,
    priority: 'Normal',
    sentiment: 'Neutral',
    status: 'Waiting',
  },
  {
    id: 'CIC-2044',
    customer: 'Kenji Watanabe',
    accountTier: 'Business',
    channel: 'Chat',
    topic: 'API rate limit increase for batch jobs',
    agent: 'An Le',
    waitMinutes: 0,
    priority: 'Normal',
    sentiment: 'Positive',
    status: 'Active',
  },
  {
    id: 'CIC-2045',
    customer: 'Priya Raman',
    accountTier: 'Starter',
    channel: 'Social',
    topic: 'Feature question about webhook retries',
    agent: 'Unassigned',
    waitMinutes: 6,
    priority: 'Normal',
    sentiment: 'Neutral',
    status: 'Waiting',
  },
  {
    id: 'CIC-2046',
    customer: 'Marcus Weber',
    accountTier: 'Enterprise',
    channel: 'Voice',
    topic: 'Production incident escalation — 5xx surge',
    agent: 'Minh Pham',
    waitMinutes: 0,
    priority: 'Urgent',
    sentiment: 'Negative',
    status: 'Resolved',
  },
  {
    id: 'CIC-2047',
    customer: 'Elena Petrova',
    accountTier: 'Business',
    channel: 'Email',
    topic: 'Seat downgrade scheduled for renewal',
    agent: 'Hoa Nguyen',
    waitMinutes: 0,
    priority: 'Normal',
    sentiment: 'Positive',
    status: 'Resolved',
  },
];

const CHANNEL_CLASS: Record<Channel, string> = {
  Chat: 'cic-channel--chat',
  Email: 'cic-channel--email',
  Voice: 'cic-channel--voice',
  Social: 'cic-channel--social',
};

const PRIORITY_CLASS: Record<Priority, string> = {
  Urgent: 'cic-pill--urgent',
  High: 'cic-pill--high',
  Normal: 'cic-pill--normal',
};

const SENTIMENT_CLASS: Record<Sentiment, string> = {
  Positive: 'cic-sentiment--positive',
  Neutral: 'cic-sentiment--neutral',
  Negative: 'cic-sentiment--negative',
};

const NEXT_STATUS: Record<ConversationStatus, ConversationStatus> = {
  Waiting: 'Active',
  Active: 'Resolved',
  Resolved: 'Waiting',
};

const ACTION_LABEL: Record<ConversationStatus, string> = {
  Waiting: 'Claim',
  Active: 'Resolve',
  Resolved: 'Reopen',
};

const SLA_THRESHOLD_MINUTES = 10;

export const App: React.FC<{ host?: HostContext }> = ({ host }) => {
  const [conversations, setConversations] =
    useState<ConversationItem[]>(INITIAL_CONVERSATIONS);
  const [searchQuery, setSearchQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState<'ALL' | Channel>('ALL');
  const [statusFilter, setStatusFilter] =
    useState<'ALL' | ConversationStatus>('ALL');

  const isInsideHost = Boolean(host);
  // Khi chạy trong Host, dùng user đăng nhập của Dashboard làm agent nhận hội thoại
  const currentAgent = host?.user.name ?? 'An Le';

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return conversations.filter((item) => {
      if (channelFilter !== 'ALL' && item.channel !== channelFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && item.status !== statusFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        item.customer.toLowerCase().includes(query) ||
        item.topic.toLowerCase().includes(query) ||
        item.agent.toLowerCase().includes(query) ||
        item.id.toLowerCase().includes(query)
      );
    });
  }, [conversations, searchQuery, channelFilter, statusFilter]);

  const metrics = useMemo(() => {
    const waiting = conversations.filter((c) => c.status === 'Waiting');
    const active = conversations.filter((c) => c.status === 'Active').length;
    const resolved = conversations.filter((c) => c.status === 'Resolved').length;
    const waited = conversations.filter((c) => c.status !== 'Active');
    const avgWait = waited.length
      ? Math.round(
          waited.reduce((sum, c) => sum + c.waitMinutes, 0) / waited.length,
        )
      : 0;
    const slaAtRisk = waiting.filter(
      (c) => c.waitMinutes >= SLA_THRESHOLD_MINUTES,
    ).length;
    const resolutionRate = conversations.length
      ? Math.round((resolved / conversations.length) * 100)
      : 0;

    return {
      waiting: waiting.length,
      active,
      avgWait,
      slaAtRisk,
      resolutionRate,
    };
  }, [conversations]);

  const handleAdvanceStatus = (id: string) => {
    const target = conversations.find((c) => c.id === id);
    if (target && host) {
      const next = NEXT_STATUS[target.status];
      if (next === 'Active') host.notify(`[CIC] ${currentAgent} đã nhận ${target.id} (${target.customer})`, 'info');
      if (next === 'Resolved') host.notify(`[CIC] ${target.id} đã được xử lý xong`, 'success');
    }
    setConversations((prev) =>
      prev.map((item) => {
        if (item.id !== id) {
          return item;
        }
        const nextStatus = NEXT_STATUS[item.status];
        return {
          ...item,
          status: nextStatus,
          agent:
            nextStatus === 'Active' && item.agent === 'Unassigned'
              ? currentAgent
              : item.agent,
          waitMinutes: nextStatus === 'Waiting' ? 3 : item.waitMinutes,
        };
      }),
    );
  };

  return (
    <section className="cic-root" aria-label="Customer Interaction Center">
      <HostBridge host={host} accent={remoteMeta.color} />
      <header className="cic-header">
        <div className="cic-title-wrap">
          <div className="cic-icon">CIC</div>
          <div>
            <h1 className="cic-title">Customer Interaction Center</h1>
            <p className="cic-subtitle">
              Omnichannel queue, agent workload, and first-response SLA tracking
            </p>
          </div>
        </div>

        <div className="cic-badges">
          <span className="cic-remote-badge">
            <span className="cic-remote-dot" />
            <span>
              {isInsideHost ? 'Running inside Host as Remote' : 'Remote Module'}{' '}
              <code className="cic-code">{remoteMeta.name}</code> v{remoteMeta.version}
            </span>
          </span>
        </div>
      </header>

      <div className="cic-metrics">
        <div className="cic-metric-card">
          <span className="cic-metric-label">Waiting in Queue</span>
          <span className="cic-metric-value cic-metric-value--warning">
            {metrics.waiting}
          </span>
          <span className="cic-metric-hint">Across all channels</span>
        </div>
        <div className="cic-metric-card">
          <span className="cic-metric-label">SLA At Risk</span>
          <span className="cic-metric-value cic-metric-value--critical">
            {metrics.slaAtRisk}
          </span>
          <span className="cic-metric-hint">
            Waiting ≥ {SLA_THRESHOLD_MINUTES} minutes
          </span>
        </div>
        <div className="cic-metric-card">
          <span className="cic-metric-label">Active Conversations</span>
          <span className="cic-metric-value">{metrics.active}</span>
          <span className="cic-metric-hint">Handled by live agents</span>
        </div>
        <div className="cic-metric-card">
          <span className="cic-metric-label">Avg. Wait</span>
          <span className="cic-metric-value">{metrics.avgWait}m</span>
          <span className="cic-metric-hint">
            {metrics.resolutionRate}% resolved today
          </span>
        </div>
      </div>

      <div className="cic-panel">
        <div className="cic-toolbar">
          <div className="cic-search-group">
            <input
              type="search"
              className="cic-input"
              placeholder="Search customer, topic, agent, or ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search conversations"
            />
            <select
              className="cic-select"
              value={channelFilter}
              onChange={(e) =>
                setChannelFilter(e.target.value as 'ALL' | Channel)
              }
              aria-label="Filter by channel"
            >
              <option value="ALL">All Channels</option>
              <option value="Chat">Chat</option>
              <option value="Email">Email</option>
              <option value="Voice">Voice</option>
              <option value="Social">Social</option>
            </select>
            <select
              className="cic-select"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | ConversationStatus)
              }
              aria-label="Filter by status"
            >
              <option value="ALL">All Statuses</option>
              <option value="Waiting">Waiting</option>
              <option value="Active">Active</option>
              <option value="Resolved">Resolved</option>
            </select>
          </div>
          <span className="cic-toolbar-meta">
            Showing {filteredConversations.length} of {conversations.length}{' '}
            conversations
          </span>
        </div>

        <div className="cic-table-wrap">
          {filteredConversations.length === 0 ? (
            <div className="cic-empty">
              No conversations match the current search or filter criteria.
            </div>
          ) : (
            <table className="cic-table">
              <thead>
                <tr>
                  <th>Conversation</th>
                  <th>Channel</th>
                  <th>Priority</th>
                  <th>Wait</th>
                  <th>Agent</th>
                  <th>Sentiment</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredConversations.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="cic-customer-name">{item.customer}</div>
                      <div className="cic-customer-meta">
                        {item.id} · {item.accountTier} · {item.topic}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`cic-channel ${CHANNEL_CLASS[item.channel]}`}
                      >
                        {item.channel}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`cic-pill ${PRIORITY_CLASS[item.priority]}`}
                      >
                        {item.priority}
                      </span>
                    </td>
                    <td>
                      <code
                        className={
                          item.status === 'Waiting' &&
                          item.waitMinutes >= SLA_THRESHOLD_MINUTES
                            ? 'cic-code cic-code--danger'
                            : 'cic-code'
                        }
                      >
                        {item.waitMinutes}m
                      </code>
                    </td>
                    <td>{item.agent}</td>
                    <td>
                      <span
                        className={`cic-sentiment ${SENTIMENT_CLASS[item.sentiment]}`}
                      >
                        ● {item.sentiment}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`cic-status cic-status--${item.status.toLowerCase()}`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="cic-action-btn"
                        onClick={() => handleAdvanceStatus(item.id)}
                      >
                        {ACTION_LABEL[item.status]}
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
