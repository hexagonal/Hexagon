import Callbacks.Settle
namespace CallStudy
namespace Timing
open Spine Closing Construction Requirements

-- One local scalar class after independent equations. Each nominal
-- argument edge carries the declaration's already computed signs.
inductive Form where
  | slot | other | pair (l r : Form) | arrow (i o : Form)
  | edge (cov contra : Bool) (child : Form)
open Form

def seen (positive : Bool) : Form → Bool
  | slot => positive
  | other => false
  | pair l r => seen positive l || seen positive r
  | arrow i o => seen (!positive) i || seen positive o
  | edge c k t => (c && seen positive t) || (k && seen (!positive) t)

def early (cs : List Form) := cs.any (seen false) && !(cs.any (seen true))

theorem criterion (cs) : early cs = true ↔
    (∃ c ∈ cs, seen false c = true) ∧ ∀ c ∈ cs, seen true c = false := by
  simp [early,List.any_eq_true]

theorem order (cs ds : List Form) (p : cs.Perm ds) : early cs = early ds := by
  apply Bool.eq_iff_iff.mpr
  simp only [criterion,p.mem_iff]

theorem packed (l r out : Form) (rest : List Form) :
    early (arrow (pair l r) out :: rest) =
    early (arrow l (arrow r out) :: rest) := by
  simp [early,seen,Bool.or_assoc]

theorem covariance (i o rest) :
    early (arrow (edge true false i) o :: rest) = early (arrow i o :: rest) := by
  simp [early,seen]

-- Adding a negative occurrence to another callback cannot override
-- an already present positive one.
theorem delay (cs c) (m : c ∈ cs) (h : seen true c = true) : early cs = false := by
  have y : cs.any (seen true) = true := List.any_eq_true.mpr ⟨c,m,h⟩
  simp [early,y]

-- A first check establishes at most the local type, never an independent
-- destination for other producers. Later facts must check at it.
def before (cs : List Form) (b : Option T) (inputs : Parts) (d : Option T) :=
  if d.isSome || !inputs.isEmpty || early cs
  then Settle.run b inputs [] [] d
  else Decision.pending []

def after (cs : List Form) (b : Option T) (inputs out rs : Parts) (d : Option T) :=
  match before cs b inputs d with
  | .reject => Decision.reject
  | .fixed t =>
    if accepts out t ∧ FinalCalls.meets rs t then .fixed t else .reject
  | .pending _ => Settle.run b inputs out rs d

theorem fixed (cs b inputs d t out rs u) (h : before cs b inputs d = .fixed t) :
    after cs b inputs out rs d = .fixed u ↔
      t = u ∧ accepts out t ∧ FinalCalls.meets rs t := by
  simp only [after,h]; split <;> grind

theorem sameOrder (cs ds b ps qs out alt rs ss d)
    (c : List.Perm cs ds) (i : List.Perm ps qs)
    (o : List.Perm out alt) (r : List.Perm rs ss) :
    after cs b ps out rs d = after ds b qs alt ss d := by
  have h : ps.isEmpty = qs.isEmpty := by
    apply Bool.eq_iff_iff.mpr
    simp only [List.isEmpty_iff,←List.length_eq_zero_iff,i.length_eq]
  have a : accepts out = accepts alt := by funext t; simp only [accepts,o.mem_iff]
  have k : FinalCalls.meets rs = FinalCalls.meets ss := by
    funext t; simp only [FinalCalls.meets,r.mem_iff]
  have e : before cs b ps d = before ds b qs d := by
    simp only [before,h,order _ _ c,Settle.order _ _ _ _ _ _ _ _ i (.refl []) (.refl [])]
  unfold after
  rw [e,Settle.order _ _ _ _ _ _ _ _ i o r]
  cases before ds b qs d <;> simp only [a,k]

def intBound := base .signed
def num (x : T) : Parts := [(false,x)]
def report := arrow slot other
def tupled := arrow (pair slot other) other
def listed := arrow (edge true false slot) other
def withTest := arrow report other
def iterator := arrow withTest other
def cycle := arrow slot slot
#guard before [report] intBound [] none == .fixed 1
#guard before [tupled] intBound [] none == .fixed 1
#guard before [listed] intBound [] none == .fixed 1
#guard before [withTest] intBound [] none == .pending []
#guard before [iterator] intBound [] none == .fixed 1
#guard before [arrow (edge true true slot) other] intBound [] none == .pending []
#guard before [arrow (edge false false slot) other] intBound [] none == .pending []
#guard before [report,cycle] intBound [] none == .pending []
#guard after [tupled] intBound [] [] (num 3) none == .fixed 1
#guard after [withTest] intBound [] (num 3) [] none == .fixed 3
#guard after [cycle] intBound [] (num 0) [] none == .fixed 1
#guard after [cycle] intBound [] (num 3) [] none == .fixed 3
#guard after [cycle] intBound (num 1) (num 3) [] none == .reject
#guard after [report] intBound (num 0) [] (num 3) none == .fixed 1
#guard after [report] (base .semi) [] [] (num 3) none == .fixed 3
#guard after [listed] intBound [] (num 3) [] none == .reject
#guard after [listed] intBound [] (num 3) [] (some 3) == .fixed 3
end Timing
end CallStudy
