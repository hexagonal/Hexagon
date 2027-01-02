import Effects.Limits
namespace Dep

inductive Mark | bare | world | fail | bang | opt | worldOpt deriving DecidableEq, Repr
def Mark.bits : Mark → Bool × Bool
  | .bare => (false,false)
  | .world => (true,false)
  | .fail | .opt => (false,true)
  | .bang | .worldOpt => (true,true)

def Mark.handles : Mark → Bool
  | .opt | .worldOpt => true
  | _ => false

def requested (w f optional : Bool) : Option Mark :=
  if optional && !f then none else
  if optional then some (if w then .worldOpt else .opt) else
  if w then some (if f then .bang else .world) else some (if f then .fail else .bare)

theorem marks (w f opt : Bool) (m : Mark) :
    requested w f opt = some m ↔ m.bits = (w,f) ∧ m.handles = opt := by
  cases w <;> cases f <;> cases opt <;> cases m <;> decide

variable {n k : Nat}
def bits (f : Interface n) (a : Inputs n) : Bool × Bool :=
  (use f a .world, use f a .failure)
def call (f : Interface n) (a : Inputs n) (m : Mark) :=
  requested (use f a .world) (use f a .failure) m.handles == some m

theorem call_iff (f : Interface n) (a : Inputs n) (m : Mark) :
    call f a m ↔ m.bits = bits f a := by simp [call,marks,bits]

theorem exactCall (g : Defs n k) (p : Body n k) (a : Inputs n) (m : Mark) :
    call (infer g p) a m ↔ m.bits = (report g p .world (a .world),report g p .failure (a .failure)) := by
  rw [call_iff]; simp [bits,use,infer,publish]

theorem bareSafe {g : Defs n k} {cb : Allowed n} {p : Body n k} {o : Obs}
    (run : Runs g cb p o) (a : Inputs n)
    (ok : ∀ i v, cb i v → ∀ d, v.bit d → a d i)
    (h : call (infer g p) a .bare) : o.trace = [] ∧ o.stop ≠ .raised := by
  rw [call_iff] at h
  have w := unobserved run .world a (fun i v e => ok i v e _) (congrArg Prod.fst h.symm)
  have f := unobserved run .failure a (fun i v e => ok i v e _) (congrArg Prod.snd h.symm)
  simp [Obs.bit] at w f
  exact ⟨w,f⟩

-- A shared slot has one interface per axis. Formal input caps are fixed
-- by the common type. No call-site argument gets to specialise that slot.
def check (p : Position) (s t : Interface n) (c : Inputs n) :=
  test p (s .world) (t .world) (c .world) &&
  test p (s .failure) (t .failure) (c .failure)

theorem check_iff (p : Position) (s t : Interface n) (c : Inputs n) :
    check p s t c ↔ ∀ d x, (∀ j, x j → c d j) → respects p ((s d).run x) ((t d).run x) := by
  simp only [check,Bool.and_eq_true,test_iff]
  exact ⟨fun ⟨w,f⟩ d => by cases d; exact w; exact f,fun h => ⟨h _,h _⟩⟩

theorem paste (g : Defs n k) (p : Body n k) (t : Interface n)
    (e : ∀ d, (t d).run = report g p d) (c : Inputs n) :
    check .both (infer g p) t c := by
  rw [check_iff]
  intro d x _
  simp [respects,infer,publish,e]

theorem recheck (s t : Interface n) (c : Inputs n) (same : check .both s t c)
    (x : Inputs n) (ok : ∀ d i, x d i → c d i) (m : Mark) :
    call s x m = call t x m := by
  have e : use s x = use t x :=
    funext fun d => (check_iff _ _ _ _).mp same d _ (ok d)
  simp [call,e]

-- Type-indexed executable core judgements. The proposition describes
-- admission independently of the finite checker used to print a verdict.
inductive Question
  | mark {n : Nat} (s : Interface n) (a : Inputs n) (m : Mark)
  | slot {n : Nat} (p : Position) (s t : Interface n) (c : Inputs n)
def admissible : Question → Prop
  | .mark s a m => m.bits = bits s a
  | .slot p s t c => ∀ d x, (∀ j, x j → c d j) → respects p ((s d).run x) ((t d).run x)
def judge : Question → Bool
  | .mark s a m => call s a m
  | .slot p s t c => check p s t c
theorem judge_iff (q : Question) : judge q ↔ admissible q := by
  cases q
  · exact call_iff _ _ _
  · exact check_iff _ _ _ _

structure Row where
  key : String
  label : String
  q : Question
  expect : Bool

def certified (r : Row) := judge r.q == r.expect
theorem row_iff (r : Row) : certified r ↔ (admissible r.q ↔ r.expect = true) := by
  rw [← judge_iff]; simp only [certified,beq_iff_eq]; exact Bool.eq_iff_iff

end Dep
