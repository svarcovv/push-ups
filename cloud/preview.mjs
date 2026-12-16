// Temporary club on loopback. Real messages require an explicit opt-in.
import {createClub,smtpDelivery} from './server.mjs';

const port=3388;
const origin='http://127.0.0.1:'+port;
const smtp=process.argv.includes('--smtp');
const server=createClub({
 origin,dbPath:':memory:',open:true,
 deliver:smtp?smtpDelivery(process.env):async(email,code)=>console.log(`\nКод для ${JSON.stringify(email)}  ${code}   (10 минут)\n`)
});
server.on('error',error=>{
 console.error(error.code==='EADDRINUSE'?'Порт 3388 уже занят. Проверь, открыт ли локальный клуб.':error.message);
 process.exitCode=1;
});
server.listen(port,'127.0.0.1',()=>{
 console.log(`Локальный клуб   ${origin}/`);
 console.log(smtp?'Коды отправляются на почту.':'Коды появятся здесь. Письма не отправляются. Используй тестовый пароль.');
 console.log('После остановки тестовые профили и подходы исчезнут. Для остановки нажми Ctrl+C.');
});
