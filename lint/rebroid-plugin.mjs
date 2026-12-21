// Rebroid's own lint rules, loaded by oxlint as a JS plugin (`jsPlugins` in an app's .oxlintrc.json).

const translatedAttributes =
  /^(aria-label|aria-description|title|placeholder|alt|label|description)$/;

export default {
  meta: { name: "rebroid" },
  rules: {
    // `.catch(() => undefined)` hides a failure without saying why.
    "no-swallowed-rejection": {
      create(context) {
        return {
          CallExpression(node) {
            const [handler] = node.arguments;
            if (
              node.callee.type === "MemberExpression" &&
              node.callee.property.name === "catch" &&
              handler?.type === "ArrowFunctionExpression" &&
              handler.body.type === "Identifier" &&
              handler.body.name === "undefined"
            ) {
              context.report({
                node: handler,
                message:
                  "Do not swallow rejections silently. Log them, or use an empty block with a comment that says why ignoring is correct.",
              });
            }
          },
        };
      },
    },
    // All web copy goes through next-intl, including the text in accessible-name and hint attributes.
    "no-inline-copy-attribute": {
      create(context) {
        return {
          JSXAttribute(node) {
            if (
              node.name.type === "JSXIdentifier" &&
              translatedAttributes.test(node.name.name) &&
              node.value?.type === "Literal" &&
              /[A-Za-z]/.test(String(node.value.value))
            ) {
              context.report({
                node: node.value,
                message:
                  "Translate this text with next-intl instead of writing it inline.",
              });
            }
          },
        };
      },
    },
  },
};
