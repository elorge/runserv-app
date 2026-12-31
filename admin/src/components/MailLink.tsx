import { Link } from 'react-router-dom';
export default function MailLink() {
  return <Link to="/mail" aria-label="Mail" title="Mail" className="p-2 rounded-lg hover:bg-gray-100 text-xl">✉</Link>;
}
