export default function PageHead({ title, children }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      <div className="head-actions">{children}</div>
    </div>
  );
}
