import Reference from "../sections/Reference";
import { collection } from "../data/collection";
export default function Ivoire() {
  return <Reference watch={collection[2]} />;
}
