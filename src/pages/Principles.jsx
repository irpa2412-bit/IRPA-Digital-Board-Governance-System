import React,{useEffect,useState}from"react";
import "../styles/principles.css";
const principlesTitle="IRPA principles: an institution serving the public";
const principles=[
["IRPA is an institution, not a person","No process, rule or decision depends on one individual. Our systems follow the workflows IRPA has set, so the work continues whoever is in post."],
["Positions are offices","When you see “ED”, it means the Office of the Executive Director. The same applies to the DIO, Finance and every other department, unit and office. No office belongs to a person, and none is private."],
["Authority is exercised by delegation","A person acts for an office only as its current appointment holder or as a delegate with a valid, recorded delegation. Each delegation has a scope, dates and a status, and it can be revoked."],
["Nobody’s absence stops the work","If one person is unavailable, another officer of the office acts. If the whole office is unavailable, its alternate office takes over. Official processes serving the public are never left waiting."],
["Controls are stewardship","Approvals, separation of duties and audit records are how we account to contributors, partners and the communities we serve. Each control protects a specific resource or person, and none exists for its own sake."],
["Nobody approves what they cannot see","The final authorising office reads the complete content of a form before it decides. Earlier stages see only what their part of the work requires."]
];
const authority=[
["The office","Holds the authority. Example: Office of the Executive Director."],
["Appointment holder","The person currently appointed to the office."],
["Delegate","An officer acting for the office under a valid delegation."],
["Alternate office","Takes over if the office cannot act in time."]
];
const confidentiality=[
["Standard","Each reviewing office sees your submitted details and completes only its own fields."],
["Restricted","Each office sees only its own fields and the basic details needed to identify the form."],
["Highly confidential","Only designated offices can read the content. Every read is recorded."]
];
const implications=[
"Address requests to an office. The system routes them to whoever is acting for it.",
"Expect your form to pass through the offices shown on its route, and to see which office is working on it.",
"Record decisions as decisions of the office. Your name appears as the person who acted.",
"Handle information only within what your office is authorised to see, and keep it inside the authorised route.",
"If you cannot act, say so. Your office’s alternate arrangements exist so the public is not kept waiting."
];
export default function PrinciplesPage(){
 const[language,setLanguage]=useState("en");
 useEffect(()=>{const previous=document.title;document.title=principlesTitle;return()=>{document.title=previous}},[]);
 return <main className="irpa-principles-page"><div className="irpa-principles-shell">
  <header className="irpa-principles-header"><a className="irpa-principles-return" href="/">← Return to IRPA workspace</a><div className="irpa-principles-language" aria-label="Language"><button type="button" onClick={()=>setLanguage("en")} aria-pressed={language==="en"}>English</button><button type="button" onClick={()=>setLanguage("sw")} aria-pressed={language==="sw"}>Kiswahili</button></div></header>
  {language==="sw"&&<p className="irpa-principles-translation-note" role="status">Kiswahili translation is not yet available. The approved English text remains displayed.</p>}
  <article className="irpa-principles-document">
   <header className="irpa-principles-intro"><p className="irpa-principles-eyebrow">IMPROVEMENT OF RANGELAND IN PASTORAL AREAS</p><h1>IRPA is an institution that serves the public.</h1><p className="irpa-principles-lead">IRPA is a non-profit organisation. Everything in our systems exists to protect the resources that contributors have entrusted to IRPA for public service.</p></header>
   <section className="irpa-principles-section"><h2>Our principles</h2>{principles.map(([heading,copy])=><div className="irpa-principle" key={heading}><h3>{heading}</h3><p>{copy}</p></div>)}</section>
   <section className="irpa-principles-section"><h2>How authority works</h2><p>Authority starts with the office. People appear only in the Employee Register and in delegation records, which can change without changing any rule or workflow.</p><ol className="irpa-authority-flow">{authority.map(([heading,copy])=><li key={heading}><strong>{heading}</strong><span>{copy}</span></li>)}</ol><aside className="irpa-principles-highlight">Every decision is recorded with the office first, then who acted, whether as holder or delegate, and which delegation applied. Replacing an office holder never rewrites the record.</aside></section>
   <section className="irpa-principles-section"><h2>How your information is protected</h2><div className="irpa-principles-table-wrap"><table><thead><tr><th>Level</th><th>Who sees what</th></tr></thead><tbody>{confidentiality.map(([level,copy])=><tr key={level}><td>{level}</td><td>{copy}</td></tr>)}</tbody></table></div><p>Technical or financial information is completed by the responsible office, not by you. You enter only what you can reasonably know.</p></section>
   <section className="irpa-principles-section"><h2>What this means for you</h2><ul className="irpa-principles-list">{implications.map(item=><li key={item}>{item}</li>)}</ul></section>
   <footer className="irpa-principles-footer">Improvement of Rangeland in Pastoral Areas (IRPA). Our principles, approved December 2026.</footer>
  </article>
 </div></main>;
}
