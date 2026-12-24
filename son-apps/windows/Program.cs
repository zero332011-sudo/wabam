using Microsoft.Web.WebView2.WinForms;
using System.Windows.Forms;
class Program {
 [STAThread] static void Main(){ApplicationConfiguration.Initialize();var form=new Form { Text="SON", Width=1100, Height=760 };var web=new WebView2 { Dock=DockStyle.Fill };form.Controls.Add(web);form.Shown+=async (_,__)=>{try{await web.EnsureCoreWebView2Async();web.CoreWebView2.NavigationStarting+=(s,e)=>{if(Uri.TryCreate(e.Uri,UriKind.Absolute,out var u)&&u.Scheme=="https"&&u.Host=="son.fadehost.app")return;e.Cancel=true;if(u?.Scheme=="https")System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(u.AbsoluteUri){UseShellExecute=true});};web.Source=new Uri("https://son.fadehost.app/");}catch(Exception e){MessageBox.Show(e.Message);}};Application.Run(form);}
}