'use strict';
const { parse } = require('acorn');
const { kindOf } = require('./components');

/** Deliberately small pure-expression subset. Unknown syntax keeps normal execution. */
function dependenciesOf(node) {
  const names = new Set();
  const setters = new Set(), data = new Set();
  function expression(source, event = false) {
    let ast;
    try { ast = parse('(' + source + '\n)', { ecmaVersion: 2022 }).body[0].expression; }
    catch { return false; }
    function visit(n, locals = new Set(), handler = false, setter = false) {
      if (!n) return true;
      switch (n.type) {
        case 'Literal': return !n.regex;
        case 'Identifier':
          if (!locals.has(n.name)) { names.add(n.name); (setter ? setters : data).add(n.name); }
          return true;
        case 'UnaryExpression': return n.operator !== 'delete' && visit(n.argument, locals, handler);
        case 'BinaryExpression': case 'LogicalExpression': return visit(n.left, locals, handler) && visit(n.right, locals, handler);
        case 'ConditionalExpression': return visit(n.test, locals, handler) && visit(n.consequent, locals, handler) && visit(n.alternate, locals, handler);
        case 'TemplateLiteral': return n.expressions.every(value => visit(value, locals, handler));
        case 'ArrayExpression': return n.elements.every(value => visit(value, locals, handler));
        case 'ObjectExpression': return n.properties.every(prop => prop.type === 'Property' && prop.kind === 'init' && !prop.method
          && (!prop.computed || visit(prop.key, locals, handler)) && visit(prop.value, locals, handler));
        case 'ArrowFunctionExpression': {
          if (!event || n.async || n.body.type === 'BlockStatement' || n.params.some(param => param.type !== 'Identifier')) return false;
          const scope = new Set([...locals, ...n.params.map(param => param.name)]);
          return visit(n.body, scope, true);
        }
        case 'CallExpression': return handler && !n.optional && visit(n.callee, locals, handler, true) && n.arguments.every(value => visit(value, locals, handler));
        default: return false;
      }
    }
    return visit(ast, new Set(), false, event && ast.type === 'Identifier');
  }
  function visit(n) {
    if (n.type === 'text') return true;
    if (n.type === 'expr') return n.complete !== false && n.recoveryText === undefined && expression(n.code);
    // Shims execute function components during serialization and may own Hooks.
    if (n.type !== 'element' || !n.closed || kindOf(n.name) === 'shim') return false;
    return n.attrs.every(attr => !['expr', 'raw'].includes(attr.kind) || expression(attr.value, /^on[A-Z]/.test(attr.name)))
      && n.children.every(visit);
  }
  if (!visit(node)) return null;
  const result = [...names].sort();
  result.setters = [...setters].filter(name => !data.has(name));
  return result;
}

function immutableBindings(statements) {
  const names = new Set();
  let body;
  try { body = parse('function __body(){\n' + statements.join(';\n') + '\n}', { ecmaVersion: 2022 }).body[0].body.body; }
  catch { return names; }
  const binding = node => {
    if (!node) return;
    if (node.type === 'Identifier') names.add(node.name);
    else if (node.type === 'ArrayPattern') node.elements.forEach(binding);
    else if (node.type === 'ObjectPattern') node.properties.forEach(prop => binding(prop.type === 'RestElement' ? prop.argument : prop.value));
    else if (node.type === 'RestElement') binding(node.argument);
    else if (node.type === 'AssignmentPattern') binding(node.left);
  };
  for (const node of body) if (node.type === 'VariableDeclaration' && node.kind === 'const') node.declarations.forEach(declaration => binding(declaration.id));
  return names;
}

module.exports = { dependenciesOf, immutableBindings };
