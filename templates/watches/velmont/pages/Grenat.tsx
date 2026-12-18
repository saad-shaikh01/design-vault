import Reference from "../sections/Reference";
import { collection } from "../data/collection";
export default function Grenat() {
  return <Reference watch={collection[0]} />;
}
