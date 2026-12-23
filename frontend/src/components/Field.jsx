export default function Field({ label, name, type = 'text', required, value, disabled }) {
  return (
    <label>{label}{required ? '' : ' (opcional)'}
      <input name={name} type={type} required={required} disabled={disabled} defaultValue={value ?? ''} />
    </label>
  );
}
