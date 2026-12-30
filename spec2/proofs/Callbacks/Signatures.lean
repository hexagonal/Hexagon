import Callbacks.Closing
namespace CallStudy
namespace Signatures
open Closing Spine Visible Visible.Shape Interactions Chains.Plan

-- Signature equations include the existing callbacks and written headers.
-- Only callbacks whose bodies are checked here create a local boundary.
structure Callback where
  freshBody : Bool
  args : List Shape
  result : Shape

def Callback.positions (c : Callback) : List Shape :=
  if c.freshBody then c.result :: c.args else []

def touches (eqs : Equations) (slot : Shape) (cs : List Callback) :=
  Policy.test eqs slot (cs.flatMap Callback.positions)

-- Declarative characterisation for a position that is still a variable
-- after independent equations. Results and arguments use the same test.
theorem full (eqs slot cs flag) (h : touches eqs slot cs = some flag) :
    flag = true ↔ ∀ ρ, solves ρ eqs → ∃ c ∈ cs, c.freshBody = true ∧
      (Policy.occursIn (act ρ slot) (act ρ c.result) ∨
       ∃ a ∈ c.args, Policy.occursIn (act ρ slot) (act ρ a)) := by
  rw [Policy.criterion eqs slot _ _ h]
  unfold Policy.necessary
  apply forall_congr'
  intro ρ
  apply forall_congr'
  intro _
  simp only [List.mem_flatMap]
  constructor
  · rintro ⟨p,⟨c,m,found⟩,occ⟩
    cases e : c.freshBody <;> simp [Callback.positions,e] at found
    refine ⟨c,m,e,?_⟩
    rcases found with rfl|g
    · exact Or.inl occ
    · exact Or.inr ⟨p,g,occ⟩
  · rintro ⟨c,m,e,w|⟨p,k,w⟩⟩
    · exact ⟨c.result,⟨c,m,by simp [Callback.positions,e]⟩,w⟩
    · exact ⟨p,⟨c,m,by simp [Callback.positions,e,k]⟩,w⟩

theorem orderIndependent (eqs slot cs ds a b)
    (h : touches eqs slot cs = some a) (k : touches eqs slot ds = some b)
    (p : cs.Perm ds) : a = b := by
  have same : a = true ↔ b = true := by
    rw [full _ _ _ _ h,full _ _ _ _ k]
    simp only [p.mem_iff]
  cases a <;> cases b <;> simp_all

-- Only a genuinely independent request reaches a nested producer.
-- A t chosen from the seed is used at the return site only.
def inspect (ps : Construction.Parts) (rs : Readers.Reads) (d : Option T) (body : Code) :=
  match body d with
  | none => Decision.reject
  | some out => classify ps out rs d

theorem inspectOk (ps rs d b t) :
    inspect ps rs d b = .fixed t ↔
      ∃ out, b d = some out ∧ choose ps out rs d = some t := by
  unfold inspect
  cases b d <;> simp [decided]

-- Observations at a concrete vector peer after a local decision.
-- A pending decision is deliberately outside this test.
def peerAt (k : Decision) (u : T) : Option T :=
  match k with
  | .fixed t => joinAt true t u
  | _ => none

def a := hole 0
def boolTy := atom 10
def vec (e : Shape) := app (atom 11) e
def keep : Callback := ⟨true,[],boolTy⟩
def fallback : Callback := ⟨true,[],vec a⟩
def predicate (newBody : Bool) : Callback := ⟨newBody,[a],boolTy⟩

-- The test models one vector literal with element x. With no linked
-- callback its conversion remains at the scalar site. Otherwise finish
-- at the call, using the contribution of its callback if any.
def beside (c : Callback) (out : Code) (x y : T) :=
  match touches [] a [c] with
  | some true => peerAt (inspect (literal x) [] none out) y
  | some false => promote (fresh (literal x)) y
  | none => none

theorem orElseOrder : ∀ x y : T,
    inspect (literal x) [] none (raw (literal y)) = .fixed x ↔ y ≤ x := by decide

theorem emptySystem (c : Callback) :
    touches [] a [c] = some (c.positions.any (fun p => (fv p).contains 0)) := by
  have k (h : within (variables []) []) :
      Visible.go (variables []) [] h = .ok hole trivial (by intros; rfl) := by
    rw [Visible.go.eq_def]
    rfl
  have z : solve [] = .ok hole trivial (by intros; rfl) := k _
  unfold touches Policy.test
  rw [z]
  simp [a,Visible.identity]

theorem resultOnly : ∀ x y : T,
    (beside keep (raw []) x y = some y ∧
      beside fallback (raw (literal x)) x y = none) ↔ x = 2 ∧ y = 3 := by
  simp only [beside,emptySystem]
  decide

theorem predicateContrast : ∀ x y : T,
    (beside (predicate false) (raw []) x y = some y ∧
      beside (predicate true) (raw []) x y = none) ↔ x = 2 ∧ y = 3 := by
  simp only [beside,emptySystem]
  decide

#guard touches [] a [keep] == some false
#guard touches [] a [fallback] == some true
#guard touches [] a [predicate false] == some false
#guard touches [] a [predicate true] == some true
#guard touches [] a [keep,predicate false,fallback] == some true
#guard touches [(a,hole 1)] (hole 1) [fallback] == some true
#guard touches [] (hole 1) [fallback] == some false
#guard beside keep (raw []) 2 3 == some 3
#guard beside fallback (raw (literal 2)) 2 3 == none
#guard inspect (literal 2) [] (some 3) (raw (literal 2)) == .fixed 3
#guard inspect (literal 2) [] none (raw (literal 3)) == .reject
#guard inspect (literal 3) [] none (raw (literal 2)) == .fixed 3
#guard beside (predicate false) (raw []) 2 3 == some 3
#guard beside (predicate true) (raw []) 2 3 == none
#guard inspect (literal 2) [] (some 3) (raw []) == .fixed 3
#guard inspect (literal 3) [] none (produced 2) == .reject
#guard inspect (literal 3) [] (some 3) (produced 2) == .fixed 3
#guard promote (append 2 counts) 3 == none
#guard Chains.run (append 2 counts) (some 3) == none
#guard promote (append 3 counts) 3 == some 3
end Signatures
end CallStudy
