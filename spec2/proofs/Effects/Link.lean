import Effects.Contracts
namespace Dep
variable {n k m r : Nat}

-- A module boundary for a fixed output invocation. No lookup of the body by the caller.
abbrev Interface (n : Nat) := Axis → Code n
abbrev Inputs (n : Nat) := Axis → Env n
def infer (g : Defs n k) (b : Body n k) : Interface n := fun d => encode (report g b d)
def use (i : Interface n) (x : Inputs n) (d : Axis) := (i d).run (x d)
def supply (a : Fin n → Interface m) (x : Inputs m) : Inputs n :=
  fun d j => use (a j) x d
def link (f : Interface n) (a : Fin n → Interface m) : Interface m :=
  fun d => encode (fun x => (f d).run (fun j => (a j d).run x))

theorem separate (f : Interface n) (a : Fin n → Interface m) (x : Inputs m) :
    use (link f a) x = use f (supply a x) := by
  funext d
  exact congrFun (reconstruct _ (subst _ (codeAdd (f d)) (fun j => (a j d).run)
    (fun j => codeAdd _))) (x d)

theorem associative (f : Interface n) (a : Fin n → Interface m) (b : Fin m → Interface r)
    (x : Inputs r) :
    use (link (link f a) b) x = use (link f fun j => link (a j) b) x := by
  rw [separate,separate,separate]
  have e : supply a (supply b x) = supply (fun j => link (a j) b) x := by
    funext d j; exact congrFun (separate (a j) b x).symm d
  rw [e]

theorem modular {g : Defs n k} {cb : Allowed n} {p : Body n k} {o : Obs}
    (run : Runs g cb p o) (a : Fin n → Interface m) (x : Inputs m)
    (ok : ∀ i v, cb i v → ∀ d, v.bit d → use (a i) x d) (d : Axis) :
    o.bit d → use (link (infer g p) a) x d := by
  rw [separate]
  unfold use infer
  rw [publish]
  exact sound run d _ (fun i v h => ok i v h d)

-- Declaration-site check at maximum admissible inputs. Do not recheck the
-- body text at a narrower instantiation.
def symbolic (i : Interface n) (c : Inputs n) := use i c
theorem symbolic_iff (i : Interface n) (c : Inputs n) (d : Axis) :
    symbolic i c d ↔ ∃ x : Inputs n, (∀ t j, x t j → c t j) ∧ use i x d := by
  constructor
  · exact fun h => ⟨c,fun _ _ => id,h⟩
  · rintro ⟨x,ok,h⟩
    exact monotone _ (codeAdd (i d)) (x d) (c d) (ok d) h

-- Only one declared acceptance domain here. A negative use reverses the
-- check. Check both directions at a shared input/output slot.
inductive Position | read | write | both deriving DecidableEq
def test (p : Position) (s t : Code n) (c : Env n) : Bool :=
  let f := fun x => s.run (cap c x)
  let g := fun x => t.run (cap c x)
  match p with
  | .read => fits f g
  | .write => fits g f
  | .both => fits f g && fits g f

def respects (p : Position) (b a : Bool) : Prop :=
  match p with
  | .read => b → a
  | .write => a → b
  | .both => b = a

theorem test_iff (p : Position) (s t : Code n) (c : Env n) : test p s t c ↔
    ∀ x, (∀ j, x j → c j) → respects p (s.run x) (t.run x) := by
  cases p
  · exact permitted _ _ (codeAdd s) (codeAdd t) c
  · exact permitted _ _ (codeAdd t) (codeAdd s) c
  · simp only [test,Bool.and_eq_true,permitted _ _ (codeAdd _) (codeAdd _),respects]
    exact ⟨fun ⟨a,b⟩ x h => Bool.eq_iff_iff.mpr ⟨a x h,b x h⟩,
      fun h => ⟨fun x a => (Bool.eq_iff_iff.mp (h x a)).mp,
        fun x a => (Bool.eq_iff_iff.mp (h x a)).mpr⟩⟩

-- A real consumer of a function of a callback. At a fixed actual input,
-- weakening a shared slot would admit a world interaction behind a bare call.
def quiet : Obs := ⟨[],.done⟩
def write : Obs := ⟨[1],.done⟩
def noDefs : Defs n 0 := Fin.elim0
def runner : Body 1 0 := .invoke 0
def writer : Body 1 0 := .prim write
def input (o : Obs) : Allowed 1 := fun _ v => v = o
def reads := infer noDefs runner .world
def writes := infer noDefs writer .world

theorem consumer :
    test .read reads writes allOn ∧ test .write reads writes allOn = false ∧
    reads.run zero = false ∧ Runs noDefs (input quiet) writer write ∧ write.bit .world := by
  exact ⟨by decide,by decide,by decide,.primitive,rfl⟩

-- A stage returning another function. Only the first stage runs a; the
-- second runs b. The second result is conditional on being invoked.
def start : Body 2 0 := .invoke 0
def later : Body 2 0 := .invoke 1
theorem stages (a : Inputs 2) (d : Axis) :
    use (infer noDefs start) a d = a d 0 ∧ use (infer noDefs later) a d = a d 1 := by
  unfold use infer
  rw [publish,publish]
  exact ⟨rfl,rfl⟩

theorem unobserved {p : Body n k} {g : Defs n k} {o : Obs} {cb : Allowed n}
    (h : Runs g cb p o) (d : Axis) (x : Inputs n)
    (ok : ∀ i v, cb i v → v.bit d → x d i)
    (bare : use (infer g p) x d = false) : o.bit d = false := by
  unfold use infer at bare
  rw [publish] at bare
  cases e : o.bit d
  · rfl
  · exact False.elim <| Bool.false_ne_true (bare.symm.trans (sound h d _ ok e))

-- Effects summarise the potential for an observation. They do not justify
-- commuting calls, nor are they the exact trace of each run.
def event (i : Nat) : Body 0 0 := .prim ⟨[i],.done⟩
def noCB : Allowed 0 := Fin.elim0
theorem orderMatters :
    (∀ d x, report noDefs (.seq (event 1) (event 2)) d x =
      report noDefs (.seq (event 2) (event 1)) d x) ∧
    Runs noDefs noCB (.seq (event 1) (event 2)) ⟨[1,2],.done⟩ ∧
    Runs noDefs noCB (.seq (event 2) (event 1)) ⟨[2,1],.done⟩ := by
  refine ⟨?_, .next .primitive rfl .primitive, .next .primitive rfl .primitive⟩
  intro d x; cases d <;> rfl

-- The handler's own effects are always part of its contract. At runtime
-- the same world inputs can give different world observations.
def logged : Body 1 0 := .protect true runner writer
def raised : Obs := ⟨[],.raised⟩
theorem cross :
    quiet.bit .world = raised.bit .world ∧
    Runs noDefs (input quiet) logged quiet ∧ Runs noDefs (input raised) logged write ∧
    quiet.bit .world ≠ write.bit .world ∧
    (∀ x, report noDefs logged .world x = true ∧ report noDefs logged .failure x = false) := by
  refine ⟨rfl, .pass (.callback rfl) (by decide), ?_, by decide, ?_⟩
  · exact Runs.caught (r := raised) (s := write) (.callback rfl) rfl .primitive
  · intro x; simp [report,logged,Body.lower,Effects.eval,writer,Obs.bit,write]
end Dep
