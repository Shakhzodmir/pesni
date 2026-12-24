// Keep the first row light and the second row dark in the chooser.
export const themes=[
  {id:"sunset",   title:"Закат",   dark:false, bar:"#ffd9d0", color:"#ec476b"},
  {id:"lagoon",   title:"Лагуна",  dark:false, bar:"#b7edf5", color:"#008aa1"},
  {id:"garden",   title:"Луг",     dark:false, bar:"#d0eee0", color:"#257b54"},
  {id:"honey",    title:"Янтарь",  dark:false, bar:"#ffe5ba", color:"#c25413"},
  {id:"lilac",    title:"Сирень",  dark:false, bar:"#e5dcff", color:"#8750cd"},
  {id:"midnight", title:"Полночь", dark:true,  bar:"#0c1437", color:"#ff87b2"},
  {id:"aurora",   title:"Сияние",  dark:true,  bar:"#06282e", color:"#60f0c6"},
  {id:"neon",     title:"Неон",    dark:true,  bar:"#211335", color:"#ff68d9"},
  {id:"ember",    title:"Костёр",  dark:true,  bar:"#30171d", color:"#ff9a55"},
  {id:"graphite", title:"Графит",  dark:true,  bar:"#141518", color:"#e2e5ee"}
] as const;

export type Theme=(typeof themes)[number];
export type Appearance={id:Theme["id"];motion:boolean};
export function validAppearance(value:unknown):value is Appearance {
  if(!value || typeof value!=="object" || !("id" in value) || !("motion" in value))return false;
  return typeof value.motion==="boolean" && themes.some(t=>t.id===value.id);
}
export const findTheme=(id:string)=>themes.find(t=>t.id===id)??themes[0];
