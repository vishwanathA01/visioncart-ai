import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { Empty } from "../components/ui";

export default function NotFound() {
  return <div className="card"><Empty icon={Compass} title="Page not found" action={<Link to="/" className="btn btn-primary btn-sm">Go to overview</Link>}>The page you're looking for doesn't exist or has moved.</Empty></div>;
}
