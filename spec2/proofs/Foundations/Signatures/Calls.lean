import Foundations.Signatures.Group
import Foundations.Scope
namespace Authority.Calls
open Short Authority.Group

-- One complete unresolved requirement at a time. Calls are directed from
-- caller to callee. Only monomorphic edges carrying this requirement
-- unchanged belong here. Outside a recursive component use ordinary
-- scheme instantiation. Locally discharged evidence needs no forwarding.
abbrev Edge := Nat × Nat
def backwards (es : List Edge) : Rules := es.map fun e => ([e.2],e.1)
def need (direct : List Nat) (es : List Edge) := ExportCheck.close direct (backwards es)

def valid (direct : List Nat) (es : List Edge) (p : Nat → Prop) :=
  (∀ i ∈ direct, p i) ∧ ∀ e ∈ es, p e.2 → p e.1

theorem propagation (direct : List Nat) (es : List Edge) :
    valid direct es (· ∈ need direct es) ∧
    ∀ p, valid direct es p → ∀ i ∈ need direct es, p i := by
  obtain ⟨incl,cl,minimal⟩ := ExportCheck.closure direct (backwards es)
  constructor
  · refine ⟨fun _ m => incl m,?_⟩
    intro e m h
    exact cl ([e.2],e.1) (List.mem_map.mpr ⟨e,m,rfl⟩) (by simpa [need] using h)
  · intro p hp
    apply minimal p hp.1
    intro r m req
    obtain ⟨e,mem,rfl⟩ := List.mem_map.mp m
    exact hp.2 e mem (req _ (List.mem_singleton_self _))

def possible (fixed : List Key) (members : Nat → Header)
    (w : Want) (direct : List Nat) (es : List Edge) :=
  (need direct es).all fun i => receives fixed (members i) w

-- Exactly when every caller on every forwarding path can receive
-- the obligation. Includes members with no direct use of the method.
theorem feasible (fixed : List Key) (members : Nat → Header)
    (w : Want) (direct : List Nat) (es : List Edge) :
    possible fixed members w direct es = true ↔
      ∃ p, valid direct es p ∧ ∀ i, p i → receives fixed (members i) w = true := by
  obtain ⟨v,m⟩ := propagation direct es
  rw [possible,List.all_eq_true]
  exact ⟨fun h => ⟨_,v,h⟩,fun ⟨p,h,a⟩ i n => a i (m p h i n)⟩

inductive Path (es : List Edge) : Nat → Nat → Prop
  | refl (i : Nat) : Path es i i
  | next {i j k} : (i,j) ∈ es → Path es j k → Path es i k

theorem reaches (es : List Edge) (ds : List Nat) :
    i ∈ need ds es ↔ ∃ j ∈ ds, Path es i j := by
  obtain ⟨v,m⟩ := propagation ds es
  constructor
  · apply m (fun i => ∃ j ∈ ds, Path es i j) _
    constructor
    · exact fun i h => ⟨i,h,.refl i⟩
    · rintro ⟨i,j⟩ e ⟨k,d,p⟩
      exact ⟨k,d,.next e p⟩
  · rintro ⟨j,d,p⟩
    induction p with
    | refl => exact v.1 _ d
    | next h _ ih => exact v.2 _ h (ih d)

-- A strong component that actually needs the requirement must make it
-- available at every independently callable member.
theorem component {fixed : List Key} {members : Nat → Header} {w : Want}
    {direct : List Nat} {es : List Edge} (ok : possible fixed members w direct es = true)
    {block : List Nat} (root : j ∈ direct) (connected : ∀ i ∈ block, Path es i j) :
    ∀ i ∈ block, receives fixed (members i) w = true := by
  intro i h
  exact List.all_eq_true.mp ok i ((reaches es direct).mpr ⟨j,root,connected i h⟩)

-- Actual call example. One member accepts an optional record, another
-- calls back using None and has no occurrence of the shared type.
def eqRow : Want := ⟨.record r,"Eq"⟩
def test : Header := ⟨.cons (.app "Option" (.record r)) (.cons (.atom "Int") .stop),
    .atom "Bool",[]⟩
def retry : Header := ⟨.cons (.atom "Int") .stop,.atom "Bool",[]⟩
def pair : Nat → Header := fun i => if i = 0 then test else retry
def cycle : List Edge := [(0,1),(1,0)]
#guard covered [] [test,retry] [eqRow]
#guard !possible [] pair eqRow [0] cycle
#guard possible [] (fun _ => test) eqRow [0] cycle
#guard possible [(.row,"r")] pair eqRow [0] cycle
#guard possible [] pair eqRow [0] [(0,1)]
#guard !possible [] pair eqRow [0] [(0,2),(2,1),(1,0)]

theorem insufficient :
    covered [] [test,retry] [eqRow] = true ∧
    ¬ ∃ p, valid [0] cycle p ∧ ∀ i, p i → receives [] (pair i) eqRow = true := by
  rw [← feasible]
  decide +kernel
end Authority.Calls
