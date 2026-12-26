export const calculator = `费用试算，每人29。
{@body const [seats,setSeats] = DIL.useState(8)}
{@body const total = seats*29}
<box gap={3}>
<title>费用试算</title>
<slider key="seats" label="人数" value={seats} onChange={setSeats} min={1} max={50}/>
<text>每月费用：{total.toFixed(2)}</text>
<Chart content={{chartType:"bar",xKey:"name",series:[{dataKey:"value"}],data:[{name:"费用",value:total}]}}/>
<button onClick={()=>GenUI.issueNewTurn("继续分析我的人数设置")}>继续分析</button>
</box>`;

export const arithmetic = `{@body const [a,setA] = DIL.useState(12)}
{@body const [b,setB] = DIL.useState(3)}
{@body const [op,setOp] = DIL.useState("+")}
{@body const result = op==="+"?a+b:op==="-"?a-b:op==="*"?a*b:b===0?"不能除以零":a/b}
<box><row><input type="number" value={a} onChange={setA}/><select value={op} onChange={setOp} options={["+","-","*","/"]}/><input type="number" value={b} onChange={setB}/></row><title>结果：{result}</title><button onClick={()=>{setA(0);setB(0);setOp("+")}}>清零</button></box>`;

export const mortgage = `{@body const [amount,setAmount] = DIL.useState(100)}
{@body const [years,setYears] = DIL.useState(30)}
{@body const [rate,setRate] = DIL.useState(3.5)}
{@body const n = Math.max(1,years*12)}
{@body const r = rate/100/12}
{@body const monthly = r===0 ? amount*10000/n : amount*10000*r*(1+r)**n/((1+r)**n-1)}
<box><slider label="贷款金额" value={amount} onChange={setAmount} min={10} max={500}/><slider label="年限" value={years} onChange={setYears} min={5} max={30}/><slider label="利率" value={rate} onChange={setRate} min={0} max={10} step={0.1}/><title>月供：{monthly.toFixed(2)}</title><Chart content={{chartType:"pie",xKey:"name",valueKey:"value",data:[{name:"本金",value:amount*10000},{name:"利息",value:monthly*n-amount*10000}]}}/></box>`;

export const wireframe = `{@body const [width,setWidth] = DIL.useState(80)}
<box><slider label="侧栏宽度" value={width} onChange={setWidth} min={40} max={140}/><svg viewBox="0 0 400 240" aria-label="页面线稿"><rect x={5} y={5} width={390} height={230} rx={8} fill="none" stroke="currentColor"/><line key="sidebar" x1={width} y1={40} x2={width} y2={235} stroke="currentColor"/><path d="M 10 40 L 390 40" fill="none" stroke="currentColor"/><svg-text x={width+10} y={90}>Content</svg-text><g opacity={0.8}><circle cx={300} cy={130} r={12}/><ellipse cx={340} cy={130} rx={15} ry={8}/><polygon points="20,80 30,100 10,100"/><polyline points="10,180 20,190 30,180" fill="none" stroke="currentColor"/></g></svg></box>`;

export const dashboard = `{@body const [query,setQuery] = DIL.useState("")}
{@body const [onlyRisk,setOnlyRisk] = DIL.useState(false)}
{@body const DATA = [{id:"a",name:"Alpha",value:120,risk:false},{id:"b",name:"Beta",value:80,risk:true},{id:"c",name:"Gamma",value:50,risk:false}]}
{@body const rows = DATA.filter(x=>x.name.toLowerCase().includes(query.toLowerCase()) && (!onlyRisk || x.risk)).slice().sort((a,b)=>b.value-a.value)}
{@body const total = rows.reduce((sum,x)=>sum+x.value,0)}
<box><input placeholder="搜索" value={query} onChange={setQuery}/><checkbox checked={onlyRisk} onChange={setOnlyRisk}>只看风险项</checkbox><title>合计：{total}</title><table><table-row header><table-cell>名称</table-cell><table-cell>数值</table-cell></table-row>{#each rows as item}<table-row key={item.id}><table-cell>{item.name}</table-cell><table-cell>{item.value}</table-cell></table-row>{/each}</table>{#if rows.length===0}<text>无匹配项</text>{/if}<Chart content={{chartType:"line",xKey:"name",series:[{dataKey:"value"}],data:rows}}/></box>`;

export const form = `{@body const [kind,setKind] = DIL.useState("personal")}
{@body const [name,setName] = DIL.useState("")}
{@body const [note,setNote] = DIL.useState("")}
<form onSubmit={()=>GenUI.issueNewTurn("提交："+name+"；备注："+note)}><radio-group value={kind} onChange={setKind}><radio value="personal">个人</radio><radio value="company">公司</radio></radio-group><label>姓名<input value={name} onChange={setName} placeholder="姓名"/></label>{#if kind==="company"}<textarea value={note} onChange={setNote} placeholder="公司说明"/>{:else}<text>个人申请</text>{/if}<button submit disabled={!name}>提交</button></form>`;

export const fiveCards = `{@body const [name,setName] = DIL.useState("")}
<box gap={3}>
<card key="first"><title>框一</title><input placeholder="名字" value={name} onChange={setName}/></card>
<card key="second"><title>框二</title><text>你好，{name}</text></card>
<card key="third"><title>框三</title><select value="a" options={["a","b","c"]}/></card>
<card key="fourth"><title>框四</title><text>补充说明</text></card>
<card key="fifth"><title>框五</title><text>最终结果</text></card>
</box>`;

export const plain = `## 普通答案\n这是 **加粗** 和一个列表。\n- 第一项\n- 第二项`;
export const literalCode = '## 示例\n```go\nfor i := 0; i < 3; i++ { fmt.Println(i) }\n```\n这是说明。';
export const scenarios = { calculator, arithmetic, mortgage, wireframe, dashboard, form, fiveCards, plain, literalCode };
