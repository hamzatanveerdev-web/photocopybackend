const express = require('express');
const router = express.Router();

const { recordBrilliantNoteDownload } = require("../Controller/brilliantNoteDownloadsController");
const {
  checkBrilliantNoteRating,
  rateBrilliantNote,
} = require("../Controller/brilliantNoteRatingsController");

const multer = require("multer");
const path = require("path");
const { PDFDocument } = require("pdf-lib");
const AdmZip = require("adm-zip");

const file = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

async function countPagesFromBuffer(buffer, originalName) {
  const ext = path.extname(originalName).toLowerCase();

  // Images: 1 page
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return 1;

  // PDF
  if (ext === ".pdf") {
    const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
    return pdf.getPageCount();
  }

  // DOCX
  if (ext === ".docx") {
    const xml = new AdmZip(buffer).readAsText("docProps/app.xml");
    const m = /<Pages>(\d+)<\/Pages>/.exec(xml);
    return m ? Number(m[1]) : 1;
  }

  throw new Error("Unsupported file type");
}

router.post("/count-pages", file.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: "File nahi mili" });
    }
    const pages = await countPagesFromBuffer(req.file.buffer, req.file.originalname);
    res.json({ success: true, pages });
  } catch (err) {
    console.error(err);
    res.status(400).json({ success: false, error: err.message });
  }
});




// Import from individual controller files
const {
  teacherlogin,
  ShopkeeperLogin,
  Login,
  registerShopkeeper,
 // verifyShopkeeperOtp,
} = require('../Controller/authController');

const {
  EnrollerdCourses,
  TeacherCoursesnotes,
  ordercount,
  orderdetail,
  isbrilliant,
  getBrilliantNotes,
  getBrilliantCourses,
  uploadBrilliantNotes,
  getallphotocopier,
  findnearest,

  studentphotocopiers,
  studentphotocopiersget,
  deletestudentselectedphotocopier,
  coursenotesonly,
  getbrilliantstudents,
} = require('../Controller/studentController');

const {

  teacherenrollcourse,
  courseNotes,
  files,
  uploadCourseNotes,
  selectspacificcoursediscipline,
  viewenrollcoursestudent,
  markbrilliant,
  getBrilliantStudentNotesRequest,
  rejectStudentNotes,
  approveStudentNotes,
  deletenotes,
  removeBrilliantStudent,
  countTeacherNotes,
  teacherquotaassignment,
  designation,
  fetchassignquotadesignations,
  getTeacherQuota,
} = require('../Controller/teacherController');

const {
  Stationery,
  Stationerygetbyid,
  editstationery,
  removestationery,
  addstationery,
  upload,
  stationerybuyrequest,
} = require('../Controller/stationeryController');

const {
  autoweeklyprint,
  deleteautoweeklyprint,
  NotesPrintRequest,
  CreateNotePrintRequest,
  personalnoteprintorder,
 // files: printFiles,
  getprintschedulebyreqno,
} = require('../Controller/printController');

const {
  getallorders,
  confirmorder,
  removeorder,
  getHistory,
  getphotocopierHistory,
  allordercount,
  updateorderstatus,
  todaypendingorders,
} = require('../Controller/orderController');

const {
  updatewalletamount,
    Wallet,
    transactions,
} = require('../Controller/walletController');

const {
  createNotification,
  sendnotification,
  receivednotification,
  removenotification,
} = require('../Controller/notificationController');


const {getallusersphotocopiers,
  getaddress,
} = require('../Controller/photocopierController');

//admin
const {  addParent, getParents, deleteParent,loginadmin } = require('../Controller/adminController');

//parent
const {loginparent,getEnrolledChildren,addParentChildren,addWalletAmount,getRecentTransactions } = require('../Controller/parent');

// Route for fetching users
router.post('/Login', Login);

router.get('/getallphotocopier', getallphotocopier);
router.post('/studentphotocopiers', studentphotocopiers);
router.get('/studentphotocopiersget', studentphotocopiersget);

router.post('/findnearest', findnearest);

router.get('/coursenotesonly', coursenotesonly);


router.get('/getbrilliantstudents', getbrilliantstudents);



router.delete('/deletestudentselectedphotocopier', deletestudentselectedphotocopier);
router.get('/EnrolledCourses', EnrollerdCourses);
router.get('/viewCoursesnotes',  TeacherCoursesnotes);
router.get('/NotesPrintRequestdetails', NotesPrintRequest); 
router.post('/autoweeklyprint', autoweeklyprint);
router.delete('/autoweeklyprint/:id',deleteautoweeklyprint);
router.get('/Wallet', Wallet);
router.get('/transactions',transactions) 
router.get('/Stationery', Stationery);
router.get('/getBrilliantNotes',getBrilliantNotes)
router.post('/brilliant-note-downloads', recordBrilliantNoteDownload)
router.get('/brilliant-note-ratings/check', checkBrilliantNoteRating)
router.post('/brilliant-note-ratings', rateBrilliantNote)
router.get('/Stationery/:id', Stationerygetbyid);
router.put('/Stationery/:id', upload.single("image"), editstationery); 
router.get('/ordercount', ordercount);
router.get('/orderdetail', orderdetail);
router.get('/getallorders',getallorders);
router.get('/getphotocopierHistory',getphotocopierHistory);
router.get('/getHistory',getHistory);
router.post('/NotesPrintRequest', CreateNotePrintRequest);
router.post('/updatewalletamount',updatewalletamount)
router.post('/stationerybuyrequest',stationerybuyrequest)
router.get('/isbrilliant',isbrilliant);
router.get('/getBrilliantCourses',getBrilliantCourses);
router.post('/addstationery', upload.single("image"), addstationery)
router.post('/uploadBrilliantNotes', upload.single("file"), uploadBrilliantNotes)
router.get('/getHistory',getHistory)
router.delete('/removestationery/:id',removestationery)

router.get('/ShopkeeperLogin', ShopkeeperLogin);
router.post('/registerShopkeeper', registerShopkeeper);
//router.post('/verifyShopkeeperOtp', verifyShopkeeperOtp);

//print route
router.get('/getprintschedulebyreqno', getprintschedulebyreqno);

//router.post('/notifications', createNotification);
router.post('/sendnotification', sendnotification);

router.put('/confirmorder', confirmorder);

router.get('/receivednotification', receivednotification);

router.delete('/removenotification',removenotification)

router.delete('/removeorder/:order_id',removeorder)
    
router.get('/allordercount',allordercount)

router.put('/updateorderstatus',updateorderstatus)

router.get(`/todaypendingorders`,todaypendingorders);

   
//teacher 
router.get('/teacherlogin',teacherlogin)
router.get('/teacherenrollcourse',teacherenrollcourse)
router.get('/courseNotes/:Course_no',courseNotes)
router.get('/viewenrollcoursestudent',viewenrollcoursestudent)
router.post('/personalnoteprintrequest',files.single("file"),personalnoteprintorder)
router.post('/uplodcoursenotes', files.single("file"), uploadCourseNotes);
router.get('/selectspacificcoursediscipline',selectspacificcoursediscipline);
router.post('/markbrilliant',markbrilliant);
router.get('/getBrilliantStudentNotesRequest',getBrilliantStudentNotesRequest);
router.put('/approveStudentNotes',approveStudentNotes);
router.put('/removeBrilliantStudent',removeBrilliantStudent);
router.put('/rejectStudentNotes',rejectStudentNotes);
router.delete('/deletenotes',deletenotes);
router.get('/teachernotescount',countTeacherNotes);
router.post('/teacherquotaassignment',teacherquotaassignment);
router.get('/designationteacher',designation);

router.get('/fetchassignquotadesignations',fetchassignquotadesignations);
router.get('/teacherquota', getTeacherQuota);

module.exports = router;

      

//admin routes
router.post('/adminlogin', loginadmin);
router.post('/addparent', addParent);
router.get('/parents', getParents);
router.delete('/parents/:id', deleteParent);


//parent routes
router.post('/parentlogin', loginparent);
router.get('/enrolledchildren', getEnrolledChildren);
router.post('/addparentchildren', addParentChildren);
router.post('/addwalletamount', addWalletAmount);
router.get('/recenttransactions', getRecentTransactions); 


//photocopier routes
router.get('/getallusersphotocopiers', getallusersphotocopiers);
router.get('/getaddress', getaddress);



