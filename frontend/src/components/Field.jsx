export default function Field({ label, name, type = 'text', required, value }) {
  return (
    <label>{label}{required ? '' : ' (opcional)'}
      <input name={name} type={type} required={required} defaultValue={value ?? ''} />
    </label>
  );
}
