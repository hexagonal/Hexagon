import Effects.Verdict
namespace Dep
namespace Table

def yes : Body 0 0 := .prim ⟨[1],.raised⟩
def done : Body 0 0 := .prim quiet
def x : Body 2 0 := .invoke 0
def y : Body 2 0 := .invoke 1
def xy : Body 2 0 := .seq x y
def optional : Body 1 0 := .protect true runner (.prim quiet)
def partialCatch : Body 1 0 := .protect false runner (.prim quiet)
def prep : Body 2 0 := .seq x (.protect true y (.prim quiet))
def together : Body 2 0 := .protect true xy (.prim quiet)
def loop (w : Bool) : Defs 0 2
  | 0 => .recur 1
  | _ => .either (.prim (if w then ⟨[1],.raised⟩ else quiet)) (.recur 0)
def entry : Body 0 2 := .recur 0

variable {n : Nat}
def sig (p : Body n 0) := infer noDefs p
def capAll : Inputs n := fun _ => allOn
def nilIn : Inputs 0 := fun _ => zero
def world : Inputs 1 := fun d _ => d == .world
def left : Inputs 2 := fun _ => single 0
def right : Inputs 2 := fun _ => single 1
def split : Inputs 2 := fun d => if d == .world then single 0 else single 1
def off : Inputs n := fun _ => zero
def legacy (p : Body n 0) : Interface n :=
  fun d => encode (face (widen (report noDefs p d)))
def follows : Interface 1 := fun _ => ⟨false,fun _ => true⟩
def constant : Interface n := fun _ => ⟨true,zero⟩
def silent : Interface n := fun _ => ⟨false,zero⟩
def failOnly : Interface n := fun d => ⟨d == .failure,zero⟩

-- Expected judgements are stated explicitly. The checker is executable on
-- closed questions. The meaning of every entry is given by 'allRows'.
def rows : List Row := [
  ⟨"M1","run(noop), bare",.mark (sig runner) off .bare,true⟩,
  ⟨"M2","run(log), world only",.mark (sig runner) world .world,true⟩,
  ⟨"M3","run(save), bare",.mark (sig runner) capAll .bare,false⟩,
  ⟨"M4","run(noop), !",.mark (sig runner) off .bang,false⟩,
  ⟨"M5","run(save), ~?",.mark (sig runner) capAll .worldOpt,true⟩,
  ⟨"M6","run(noop), ?",.mark (sig runner) off .opt,false⟩,
  ⟨"S1","later(noop, save), first call bare",.mark (sig x) right .bare,true⟩,
  ⟨"S2","same result invoked, !",.mark (sig y) right .bang,true⟩,
  ⟨"S3","later(save, noop), first call !",.mark (sig x) left .bang,true⟩,
  ⟨"S4","same result invoked, bare",.mark (sig y) left .bare,true⟩,
  ⟨"S5","first callback writes, second may fail, first stage ~",.mark (sig x) split .world,true⟩,
  ⟨"S6","same inputs, second stage ^",.mark (sig y) split .fail,true⟩,
  ⟨"S7","same inputs, sequence both, !",.mark (sig xy) split .bang,true⟩,
  ⟨"S8","factory receives save, result uses only its own quiet callback, bare",.mark (sig y) left .bare,true⟩,
  ⟨"S9","factory receives noop, result uses only factory callback, bare",.mark (sig x) right .bare,true⟩,
  ⟨"S10","S9 after explicit follows-all, bare",.mark (legacy x) right .bare,false⟩,
  ⟨"S11","S9 after explicit follows-all, !",.mark (legacy x) right .bang,true⟩,
  ⟨"S12","carried callback actually runs save, bare",.mark (sig y) right .bare,false⟩,
  ⟨"H1","fully covered save, ~",.mark (sig optional) capAll .world,true⟩,
  ⟨"H2","partial coverage of save, ~",.mark (sig partialCatch) capAll .world,false⟩,
  ⟨"H3","covered failure, logging handler, quiet input, bare",.mark (sig logged) off .bare,false⟩,
  ⟨"H4","capture invocation only, argument fails, ^",.mark (sig prep) (fun d => if d == .failure then allOn else zero) .fail,true⟩,
  ⟨"H5","capture whole expression, same argument, bare",.mark (sig together) (fun d => if d == .failure then allOn else zero) .bare,true⟩,
  ⟨"H6","handler checked once, later quiet input, bare",.mark (sig optional) off .bare,true⟩,
  ⟨"R1","two recursive members, no source, bare",.mark (infer (loop false) entry) nilIn .bare,true⟩,
  ⟨"R2","second member may save, first bare",.mark (infer (loop true) entry) nilIn .bare,false⟩,
  ⟨"R3","same group, first !",.mark (infer (loop true) entry) nilIn .bang,true⟩,
  ⟨"I1","non-failing implementation fits failure ceiling",.slot .read (sig done) failOnly capAll,true⟩,
  ⟨"I2","known non-failing implementation, bare",.mark (sig done) nilIn .bare,true⟩,
  ⟨"I3","same member taken as value under ceiling, bare",.mark failOnly nilIn .bare,false⟩,
  ⟨"I4","same member taken as value under ceiling, ?",.mark failOnly nilIn .opt,true⟩,
  ⟨"I5","abstract member may save, bare",.mark constant nilIn .bare,false⟩,
  ⟨"I6","world effect exceeds failure-only ceiling",.slot .read (sig yes) failOnly capAll,false⟩,
  ⟨"V1","Cell, same unary dependency both ways",.slot .both (sig runner) follows capAll,true⟩,
  ⟨"V2","same Cell result called with save, bare",.mark follows capAll .bare,false⟩,
  ⟨"V3","opaque invariant slot, same dependency",.slot .both (sig runner) follows capAll,true⟩,
  ⟨"V4","same opaque result called with save, bare",.mark follows capAll .bare,false⟩,
  ⟨"V5","read-only view allows broader output",.slot .read (sig runner) constant capAll,true⟩,
  ⟨"V6","same change in a writable position",.slot .write (sig runner) constant capAll,false⟩,
  ⟨"V7","same change at an existing shared slot",.slot .both (sig runner) constant capAll,false⟩,
  ⟨"V8","existing shared slot follows first, claimed second",.slot .both (sig x) (sig y) capAll,false⟩,
  ⟨"V9","pure-only callback domain, shared dependence equals silence",.slot .both (sig runner) silent off,true⟩,
  ⟨"V10","arbitrary callback domain, same claim",.slot .both (sig runner) silent capAll,false⟩
]

theorem checked : rows.all certified = true := by decide +kernel
theorem allRows (r : Row) (h : r ∈ rows) : admissible r.q ↔ r.expect = true :=
  (row_iff r).mp (List.all_eq_true.mp checked r h)
theorem distinct : (rows.map Row.key).Nodup := by decide +kernel

-- Universal counterparts of the examples, including all effect assignments.
theorem schedule (a : Inputs 2) (d : Axis) :
    use (sig x) a d = a d 0 ∧ use (sig y) a d = a d 1 ∧
    use (sig xy) a d = (a d 0 || a d 1) := by
  simp only [sig,use,infer,publish]
  exact ⟨rfl,rfl,rfl⟩

theorem protectRule (a : Inputs 1) :
    use (sig optional) a .world = a .world 0 ∧ use (sig optional) a .failure = false ∧
    use (sig partialCatch) a .failure = a .failure 0 := by
  simp only [sig,use,infer,publish]
  simp [report,optional,partialCatch,Body.lower,runner,pad,Effects.eval,quiet,Obs.bit]

theorem scope (a : Inputs 2) :
    use (sig prep) a .failure = a .failure 0 ∧ use (sig together) a .failure = false ∧
    use (sig prep) a .world = use (sig together) a .world := by
  simp only [sig,use,infer,publish]
  simp [report,prep,together,x,y,xy,Body.lower,pad,Effects.eval,quiet,Obs.bit]
  cases a .world 0 <;> cases a .world 1 <;> rfl

theorem recurse (w : Bool) (d : Axis) :
    use (infer (loop w) entry) nilIn d = w := by cases w <;> cases d <;> rfl

end Table
end Dep
