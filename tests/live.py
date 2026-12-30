import re, subprocess,json,pathlib
source=(pathlib.Path(__file__).parent.parent/'public/config.js').read_text()
url,key=[re.search(k+":'([^']+)'",source)[1] for k in ['url','publishableKey']]
assert key.startswith('sb_publishable_') and url=='https://yomwjkkkmirdxxaaoolw.supabase.co'
def probe(path,body=None,origin='https://staging.morethantechnologyllc.com'):
 args=['curl','--max-time','20','-sS','-w','\\n%{http_code}',url+path,'-H','apikey: '+key,'-H','Origin: '+origin,'-H','Content-Type: application/json']
 if body:args+=['-d',json.dumps(body)]
 r=subprocess.check_output(args).decode()
 data,status=r.rsplit('\n',1)
 try:data=json.loads(data)
 except:data={}
 return int(status),data
if __name__=='__main__':
 a,b=probe('/auth/v1/settings')
 print('auth',a,{k:b.get(k) for k in ['disable_signup','mailer_autoconfirm','mfa_enabled','mfa_totp_enroll_enabled','mfa_totp_verify_enabled']})
 for command in ('catalog','resources','me','overview','list','checkout','submit'):
  code,res=probe('/functions/v1/mtt',{'action':command,'kind':'Users'})
  print(command,code,len(res) if isinstance(res,list) else res.get('error'))
 print('unapproved origin',probe('/functions/v1/mtt',{'action':'catalog'},'https://invalid.example')[0])
 print('direct table access',probe('/rest/v1/mtt_records?select=id&limit=0')[0])
