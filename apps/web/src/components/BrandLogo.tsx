import logo from '../assets/grgd-logo.png';

export default function BrandLogo() {
  return (
    <img
      className="grgd-logo"
      src={logo}
      width={2048}
      height={745}
      alt="GRGD — Gerência de Relacionamento do Governo Digital"
    />
  );
}
