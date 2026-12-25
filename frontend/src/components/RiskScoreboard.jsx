import { pretty, screeningLabel } from './caseGraph';

export default function RiskScoreboard({ data }) {
  const score = data.risk_score;
  const tone = score >= 65 ? 'red' : score >= 30 ? 'amber' : 'neutral';
  return (
    <div className="case-metrics">
      <div className={`case-score ${tone}`}>
        <span>Risk score</span>
        <strong>{score ?? '—'}<small> / 100</small> · {pretty(data.risk_label) || 'Unrated'}</strong>
      </div>
      <div><span>Recommended action</span><strong>{data.action_required || 'Human Review'}</strong></div>
      <div>
        <span>OFAC name screening</span>
        <strong className={data.sanctions_status === 'clear' ? '' : 'case-warning'} title={data.sanctions_detail}>
          {screeningLabel(data)}
        </strong>
      </div>
      <div>
        <span>Beneficial owner</span>
        <strong title={data.resolved_ubo}>{data.resolved_ubo || 'Unresolved'}</strong>
      </div>
    </div>
  );
}
