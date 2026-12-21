/*!
somegraphsts

# The MIT License (MIT)

Copyright © 2026 Weizmann Institute of Science

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

--------------------------------------------------------------------------------

somegraphsts holds these packages, each under its own license.
*/
"use strict";(()=>{var f=new Set(["PngFormat","SvgFormat","PdfFormat"]),h="data:image/svg+xml,",w="somegraphs-graph";async function S(e,r){try{let a=l(e);await m(SomeGraphs.used_fonts(a));let n=await a.compile({size:r});return{figure:n.to_json(),sizes:SomeGraphs.page_message(SomeGraphs.to_wire(n.sizes,{name:"sizes"}))}}catch(a){return p(a)}}async function E(e,r,a){try{c(r);let n=l(e),o=x(w,HTMLElement);o.style.width=`${String(a.width)}px`,o.style.height=`${String(a.height)}px`;let s=SomeGraphs.used_fonts(n);await m(s);let i=await SomeGraphs.show_graph(o,n),t,g;try{t=i.sizes,g=await u(o,t.figure)}finally{i.close()}let y=d(await SomeGraphs.drawing_content(g,r,t,s));return{format:r,content:y,sizes:SomeGraphs.page_message(SomeGraphs.to_wire(t,{name:"sizes"}))}}catch(n){return p(n)}}async function G(e,r,a){try{c(r);let n=SomeGraphs.page_message_wire(JSON.parse(a),{name:"sizes"}),o=SomeGraphs.from_wire("GraphSizes",n.json,n.buffers,{name:"sizes"}),s=JSON.parse(e),i=SomeGraphs.figure_fonts(s.layout);await m(i);let t=await u(s,o.figure);return{format:r,content:d(await SomeGraphs.drawing_content(t,r,o,i))}}catch(n){return p(n)}}async function _(e){try{let r=l(e);if(!(r instanceof SomeGraphs.HeatmapGraph))throw new Error(`can't place a ${r.kind}, only a HeatmapGraph`);let a=await SomeGraphs.place_heatmap(r);return{placement:SomeGraphs.page_message(SomeGraphs.to_wire(a,{name:"placement"}))}}catch(r){return p(r)}}function l(e){let r=SomeGraphs.page_message_wire(e,{name:"graph"});return SomeGraphs.from_wire("Graph",r.json,r.buffers,{name:"graph"})}async function m(e){await SomeGraphs.load_fonts(e,void 0,!0)}function c(e){if(!f.has(e))throw new Error(`not a format of a static drawing: ${e}`)}function x(e,r){let a=document.getElementById(e);if(!(a instanceof r))throw new Error(`the export page has no ${r.name} #${e}`);return a}function d(e){return typeof e=="string"?e:SomeGraphs.base64(e)}async function u(e,r){SomeGraphs.announce_draw(e instanceof HTMLElement?{data:e.data}:e);let a=await R().toImage(e,{format:"svg",width:r.width,height:r.height});if(!a.startsWith(h))throw new Error(`Plotly gave no SVG data URL: ${a.slice(0,40)}`);return decodeURIComponent(a.slice(h.length))}function R(){let e=globalThis.Plotly;if(e===void 0)throw new Error("the export page has no global Plotly");return e}function p(e){return e instanceof SomeGraphs.InvalidGraphError?{error:{kind:"invalid_graph",message:e.message}}:e instanceof SomeGraphs.FontLoadError?{error:{kind:"font_load",message:e.message}}:{error:{kind:"internal",message:e instanceof Error?e.stack??e.message:String(e)}}}globalThis.SomeGraphsExport={compile:S,render_graph:E,render_figure:G,place_heatmap:_};})();
