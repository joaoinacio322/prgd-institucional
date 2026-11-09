export default function PublicEventLink({ id }: { id: string }) {
  return (
    <a className="secondary wide" href={'/eventos/' + id}>
      Página de divulgação
    </a>
  );
}
