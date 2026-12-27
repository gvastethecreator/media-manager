import { Take, Note } from "./ui/Take";
import { Keys } from "./ui/Keys";
import { One } from "./ui/One";
import { Foot } from "./ui/Foot";
import { Ask } from "./ui/Ask";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ui, start, sheet } from "./state";
import { Top } from "./ui/Top";
import { Table } from "./ui/Table";
import { OpenFolder } from "./ui/OpenFolder";
function App() {
	return (
		<>
			<Top />
			<Ask />
			<Table />
			<Foot />
			{ui.one && <One key={ui.one.id} it={ui.one} />}
			{ui.sheet && (
				<>
					<div id="scrim" onClick={() => sheet()} />
					<aside id="sheet" role="dialog" aria-modal="true">
						{ui.sheet === "open" ? (
							<OpenFolder />
						) : ui.sheet === "take" ? (
							<Take />
						) : ui.sheet === "note" ? (
							<Note />
						) : (
							<Keys />
						)}
					</aside>
				</>
			)}
			<div role="status" className={ui.message ? "in" : ""} id="toast">
				{ui.message}
			</div>
		</>
	);
}
const root = createRoot(document.querySelector("#app")!);
ui.render = () => root.render(<App />);
flushSync(ui.render);
start();
