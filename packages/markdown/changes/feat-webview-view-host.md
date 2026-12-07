- Plugins can provide sidebar webview views: `views.webviewView(viewId,
  { resolve })` hands over a view with the same `webview` as a panel's, its
  visibility and disposal, and `onPageReady`, which fires with the first
  message of each new page (after resolve, after HTML is set, and after the
  view is shown again, since VS Code destroys a hidden view's page). A
  manifest view with `type: "webview"` is contributed as a webview view.
  Registering loads nothing; the HTML and scripts load when VS Code first
  shows the view. No plugin provides one yet.
